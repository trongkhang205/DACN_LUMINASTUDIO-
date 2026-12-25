import { NextRequest, NextResponse } from "next/server";
import { supportsLocalSpeech } from "@/lib/translate-utils";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getChapterText, audioTextKey } from "@/lib/chapter-translation-cache";
import { verifyChapterAccess } from "@/lib/auth-utils";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  EmotionMode,
  getVoicePairForLang,
  LANG_VOICE_PAIRS,
  splitEmotionAwareChunks,
} from "@/lib/audio-emotion";
import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";

interface SynthChunkResult {
  audioBase64: string | null;
  rawMeta: any[];
  durationMs: number;
  engine: string;
  fromPrewarm: boolean;
}

// Chia sẻ Promise đang chạy (In-Flight Deduplication): nếu Pre-warm đang sinh Chunk 0 mà user bấm Play -> dùng chung kết quả, KHÔNG xếp hàng chờ lặp!
const gAudio = globalThis as unknown as {
  __luminaInflightChunks?: Map<string, Promise<SynthChunkResult>>;
};
const INFLIGHT_CHUNKS: Map<string, Promise<SynthChunkResult>> =
  gAudio.__luminaInflightChunks ?? (gAudio.__luminaInflightChunks = new Map());

async function synthesizeWithFPT(text: string, speed: number): Promise<string | null> {
  const fptApiKey = process.env.FPTAI_API_KEY || process.env.FPT_API_KEY;
  if (!fptApiKey) return null;
  try {
    const fptSpeed = Math.max(-3, Math.min(3, Math.round((speed - 1.0) * 3)));
    const fptRes = await axios.post(
      "https://api.fpt.ai/hmi/tts/v5",
      text.slice(0, 4500),
      {
        headers: {
          "api-key": fptApiKey,
          voice: "banmai",
          speed: String(fptSpeed),
          "Content-Type": "text/plain",
        },
        timeout: 20000,
      }
    );
    const mp3Url: string | undefined = fptRes.data?.async;
    if (!mp3Url) return null;

    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 900));
      const head = await axios.head(mp3Url, { timeout: 3000 }).catch(() => null);
      if (head && head.status === 200) break;
    }
    return mp3Url;
  } catch (err: any) {
    console.error("[FPT TTS Error]:", err?.message || err);
    return null;
  }
}

/**
 * Nhận diện chính xác ĐỦ 11 NGÔN NGỮ: vi, en, ja, ko, zh-CN/zh-TW, fr, de, es, ru, th, id.
 * - Sửa lỗi V7: KHÔNG BAO GIỜ nhận nhầm Tiếng Pháp (fr) / Tây Ban Nha (es) sang Tiếng Việt!
 * - Chỉ dùng ký tự ĐẶC HỮU của Tiếng Việt (ă, đ, ơ, ư, dấu hỏi/ngã/nặng/mũ kép) khi phát hiện tự động.
 */
function detectTextLanguage(text: string, hintLang?: string): string {
  if (typeof hintLang === "string" && hintLang.toLowerCase().split("-")[0] === "ja") return "ja";
  const sample = (text || "").slice(0, 1200);
  // 1. Ưu tiên nhận diện hệ chữ viết không trùng lặp (Script-level)
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) return "ja";
  if (/[\uac00-\ud7af]/.test(sample)) return "ko";
  if (/[\u4e00-\u9fff]/.test(sample)) {
    return hintLang === "zh-TW" ? "zh-TW" : "zh-CN";
  }
  if (/[\u0e00-\u0e7f]/.test(sample)) return "th";
  if (/[\u0400-\u04ff]/.test(sample)) return "ru";

  // 2. Nếu người dùng đã chọn rõ ngôn ngữ đích (vd: fr, es, de, id, en, vi) -> tin cậy tuyệt đối
  const cleanHint = (hintLang || "").trim();
  if (cleanHint && cleanHint !== "auto") {
    if (LANG_VOICE_PAIRS[cleanHint]) return cleanHint;
    const shortHint = cleanHint.split("-")[0].toLowerCase();
    if (LANG_VOICE_PAIRS[shortHint]) return shortHint;
  }

  // 3. Ký tự ĐẶC HỮU CHỈ CÓ Ở TIẾNG VIỆT (loại hoàn toàn à/á/è/é/ê/â/ô/í/ó/ú/ù vốn trùng Pháp & Tây Ban Nha!)
  const uniqueViMatches = sample.match(
    /[ăđơưạảãằắặẳẵầấậẩẫẹẻẽềếệểễịỉĩọỏõồốộổỗờớợởỡụủũừứựửữỳỵỷỹ]/gi
  );
  if (uniqueViMatches && uniqueViMatches.length >= 3) return "vi";

  // 4. Nhận diện cơ bản cho Latin khác khi hintLang = "auto"
  if (/[äöüß]/i.test(sample)) return "de";
  if (/[ñ¿¡]/i.test(sample)) return "es";
  if (/[çœæ]/i.test(sample)) return "fr";

  return "en";
}

function resolveVoiceForText(
  text: string,
  requestedVoice: string | undefined,
  engine: string | undefined,
  hintLang?: string,
  preferredGender?: "female" | "male"
): { lang: string; voice: string } {
  const lang = detectTextLanguage(text, hintLang);
  const pair = getVoicePairForLang(lang);
  const langPrefix = lang.split("-")[0].toLowerCase();

  // Tiếng Việt + chế độ Studio AI cục bộ (NEURAL mặc định): ưu tiên 6 giọng Kokoro-Vietnamese 24kHz!
  if (lang === "vi" && engine !== "EDGE" && engine !== "GOOGLE") {
    if (requestedVoice && requestedVoice.startsWith("kokoro:")) {
      return { lang, voice: requestedVoice };
    }
    return {
      lang,
      voice: preferredGender === "male" ? "kokoro:manh_dung" : "kokoro:ngoc_huyen",
    };
  }

  // Nếu người dùng chọn đúng giọng Edge thuộc ngôn ngữ này (và không phải giọng chết KatjaNeural) -> giữ nguyên
  if (
    requestedVoice &&
    requestedVoice !== "de-DE-KatjaNeural" &&
    !requestedVoice.startsWith("kokoro:") &&
    requestedVoice.toLowerCase().startsWith(langPrefix + "-")
  ) {
    return { lang, voice: requestedVoice };
  }

  if (preferredGender === "male") {
    return { lang, voice: pair.male.id };
  }
  return { lang, voice: pair.female.id };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ chapterId: string }> }
) {
  try {
    const { chapterId } = await params;

    const access = await verifyChapterAccess(chapterId);
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.message },
        { status: access.reason === "NOT_FOUND" ? 404 : access.reason === "UNAUTHORIZED" ? 401 : 403 }
      );
    }

    const session = await getServerSession(authOptions);
    const userRole = Number((session?.user as any)?.role || 0);
    const isAdminUser = userRole >= 1;
    const isPrewarmQuery = request.nextUrl.searchParams.get("prewarm") === "1";
    const rateKey = `audio:${(session?.user as any)?.id || getClientIp(request)}`;
    // Mở rộng giới hạn hợp lý (60 req/phút) để hỗ trợ prewarm ngầm 2 giọng thay thế + đổi qua lại giọng & ngôn ngữ tức thì
    const rl = checkRateLimit(rateKey, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Bạn thao tác quá nhanh, vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const {
      voice,
      speed,
      engine,
      language,
      gender,
      emotionMode: rawEmotionMode,
      multiVoice: rawMultiVoice,
      prewarm: prewarmBody,
      inline: inlineBody,
      startFromChunk: rawStartChunk,
      forceSkipTier: rawForceSkipTier,
    } = body;
    const ALLOWED_SKIP_TIERS = new Set(["kokoro", "piper", "edge", "google", "google_only"]);
    // [V37-M17] Khi người dùng chọn trực tiếp engine="GOOGLE", định tuyến thẳng tới Google TTS (bỏ qua Kokoro/Edge)
    const forceSkipTier: string | null =
      engine === "GOOGLE"
        ? "google_only"
        : isAdminUser && typeof rawForceSkipTier === "string" && ALLOWED_SKIP_TIERS.has(rawForceSkipTier.trim().toLowerCase())
          ? rawForceSkipTier.trim().toLowerCase()
          : null;
    const isPrewarm = isPrewarmQuery || Boolean(prewarmBody);
    const isInlinePrewarm =
      request.nextUrl.searchParams.get("inline") === "1" || Boolean(inlineBody);
    const startFromChunk =
      typeof rawStartChunk === "number" && Number.isInteger(rawStartChunk) && rawStartChunk > 0
        ? rawStartChunk
        : 0;
    const isMultiVoice = Boolean(rawMultiVoice);
    const emotionMode: EmotionMode =
      rawEmotionMode && ["auto", "storyteller", "dramatic", "gentle", "cheerful"].includes(rawEmotionMode)
        ? rawEmotionMode
        : "auto";
    const preferredGender: "female" | "male" | undefined =
      gender === "male" || gender === "female" ? gender : undefined;

    let { text } = body;

    if (!text) {
      const chapter = await getChapterText(chapterId);
      if (!chapter) {
        return NextResponse.json({ error: "Chương không tồn tại" }, { status: 404 });
      }
      text = chapter.contentTranslated || chapter.contentOriginal || "";
    }

    if (!text || !text.trim()) {
      return NextResponse.json(
        { error: "Thiếu dữ liệu văn bản để chuyển đổi âm thanh" },
        { status: 400 }
      );
    }

    const safeText = String(text);
    if (!isAdminUser && safeText.length > 20_000) {
      return NextResponse.json(
        { error: "Độ dài văn bản vượt quá giới hạn cho phép (tối đa 20.000 ký tự)." },
        { status: 400 }
      );
    }
    const spd = parseFloat(speed) || 1.0;
    const { lang: detectedLang, voice: targetVoice } = resolveVoiceForText(
      safeText,
      voice,
      engine,
      language,
      preferredGender
    );

    const cacheDir = path.join(process.cwd(), "public", "audio", "cache");
    const preferLocal = supportsLocalSpeech(detectedLang) && engine !== "EDGE" && engine !== "GOOGLE";
    const mvTag = isMultiVoice ? "mv2" : "mv0";
    // [V18-Fix2 + V28 RadioDrama] Tách cache rạch ròi giữa đọc đơn giọng và chế độ Phân vai đa giọng
    const cacheVersion = detectedLang === "ja" ? "v93-ja" : "v92";
    const cacheKeyBase = `${chapterId}|${cacheVersion}|${mvTag}|${engine || "NEURAL"}|${targetVoice}|${spd}|${emotionMode}|${audioTextKey(safeText)}`;
    const cacheHash = crypto.createHash("sha256").update(cacheKeyBase).digest("hex").slice(0, 24);
    const cachePath = path.join(cacheDir, `${cacheHash}.ndjson`);

    const chunks = splitEmotionAwareChunks(safeText, spd, emotionMode, isMultiVoice);
    if (chunks.length === 0) {
      return NextResponse.json({ error: "Không có nội dung hợp lệ để đọc" }, { status: 400 });
    }

    const resolveChunkVoiceAndPitch = (idx: number): { voice: string; pitch: string } => {
      const ch = chunks[idx];
      if (!isMultiVoice || !ch.speakerRole) {
        return { voice: targetVoice, pitch: ch.pitchStr };
      }
      if (preferLocal && detectedLang === "vi") {
        if (ch.speakerRole === "female") return { voice: "kokoro:ngoc_huyen", pitch: ch.pitchStr };
        if (ch.speakerRole === "male") return { voice: "kokoro:manh_dung", pitch: ch.pitchStr };
        return { voice: "kokoro:tuan_ngoc", pitch: ch.pitchStr };
      }
      const pair = getVoicePairForLang(detectedLang);
      if (ch.speakerRole === "female") {
        return { voice: pair.female.id, pitch: ch.pitchStr };
      }
      if (ch.speakerRole === "male") {
        return { voice: pair.male.id, pitch: ch.pitchStr === "+0Hz" ? "+1Hz" : ch.pitchStr };
      }
      // Người kể chuyện trầm hơn nhẹ so với lời thoại nam
      return { voice: pair.male.id, pitch: "-2Hz" };
    };

    const getChunkCacheKey = (idx: number) => {
      const ch = chunks[idx];
      const { voice: cVoice, pitch: cPitch } = resolveChunkVoiceAndPitch(idx);
      const raw = `ck|${cacheVersion}|${mvTag}|${preferLocal ? "kokoro" : engine || "EDGE"}|${cVoice}|${ch.rateStr}|${cPitch}|${ch.text}`;
      return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 24);
    };
    const chunk0CachePath = path.join(cacheDir, `ck_${getChunkCacheKey(0)}.json`);

    // Nếu là toàn bộ chương (startFromChunk === 0) và đã có full disk cache -> trả tức thì (<15ms)!
    if (!isPrewarm && startFromChunk === 0 && !forceSkipTier && fs.existsSync(cachePath)) {
      const cachedNdjson = fs.readFileSync(cachePath, "utf-8");
      if (cachedNdjson.trim()) {
        return new Response(cachedNdjson, {
          headers: {
            "Content-Type": "application/x-ndjson",
            "X-Audio-Cache": "HIT",
            "X-Audio-Voice": targetVoice,
            "X-Audio-Lang": detectedLang,
          },
        });
      }
    }

    // 1. Engine FPT.AI TTS v5 (chỉ cho phép Manager/Owner chủ động gọi để bảo vệ quota trả phí)
    if (isAdminUser && !isPrewarm && engine === "FPT" && detectedLang === "vi") {
      const fptUrl = await synthesizeWithFPT(safeText, spd);
      if (fptUrl) {
        const line =
          JSON.stringify({
            chunkIndex: 0,
            totalChunks: 1,
            audio: fptUrl,
            metadata: [],
            baseOffset: 0,
            failed: false,
            voice: "fpt:banmai",
            engine: "fpt:banmai",
            emotion: chunks[0].emotionId,
            emotionLabel: chunks[0].emotionLabel,
            clientVolume: chunks[0].clientVolume,
            lang: detectedLang,
          }) + "\n";
        return new Response(line, {
          headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache" },
        });
      }
    }

    // 2. Engine Edge-TTS 3 Tầng + Cảm xúc động qua Python AI Microservice (:8001)
    // [V18-GĐ4] Cache trạng thái /health 8 giây trên globalThis (tránh gọi /health lặp lại chặn cache đĩa!)
    const rawAiUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:8001";
    const aiServiceUrl = rawAiUrl.replace("://localhost:", "://127.0.0.1:").replace(/\/+$/, "");
    const gAudioHealth = globalThis as unknown as { __luminaAiHealth?: { ok: boolean; expiresAt: number } };
    const nowHealth = Date.now();
    let aiHealthy = false;
    if (gAudioHealth.__luminaAiHealth && gAudioHealth.__luminaAiHealth.expiresAt > nowHealth) {
      aiHealthy = gAudioHealth.__luminaAiHealth.ok;
    } else {
      aiHealthy = await axios
        .get(`${aiServiceUrl}/health`, { timeout: 4500 })
        .then((r) => r.status === 200)
        .catch(() => false);
      gAudioHealth.__luminaAiHealth = { ok: aiHealthy, expiresAt: nowHealth + (aiHealthy ? 8000 : 2000) };
    }

    if (aiHealthy) {
      const totalChunks = chunks.length;
      const headers = process.env.AI_SERVICE_SECRET
        ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
        : undefined;

      const synthOne = async (idx: number, abortSignal?: AbortSignal): Promise<SynthChunkResult> => {
        if (abortSignal?.aborted) {
          return {
            audioBase64: null,
            rawMeta: [],
            durationMs: 0,
            engine: "aborted",
            fromPrewarm: false,
          };
        }

        const ch = chunks[idx];
        const ckKey = getChunkCacheKey(idx);
        const ckPath = path.join(cacheDir, `ck_${ckKey}.json`);

        // 1. Kiểm tra Disk Cache bất đồng bộ cho từng chunk (đổi qua lại giữa các giọng đã nghe -> tức thì <10ms!)
        if (!forceSkipTier) {
          try {
            const rawCached = await fs.promises.readFile(ckPath, "utf-8");
            const cached = JSON.parse(rawCached);
            if (cached?.audioBase64) {
              return {
                audioBase64: cached.audioBase64 as string,
                rawMeta: (cached.rawMeta || []) as any[],
                durationMs: Number(cached.durationMs) || 0,
                engine: (cached.engine || "kokoro:ngoc_huyen") as string,
                fromPrewarm: true,
              };
            }
          } catch {}
        }

        // 2. In-Flight Deduplication an toàn: KHÔNG gắn abortSignal của 1 khách vào jobPromise dùng chung
        // để tránh 1 tab đóng làm văng lỗi "aborted" cho tab khác đang chờ cùng chunk!
        if (!forceSkipTier && INFLIGHT_CHUNKS.has(ckKey)) {
          return INFLIGHT_CHUNKS.get(ckKey)!;
        }

        const jobPromise = (async (): Promise<SynthChunkResult> => {
          try {
            const { voice: chunkVoice, pitch: chunkPitch } = resolveChunkVoiceAndPitch(idx);
            const res = await axios.post(
              `${aiServiceUrl}/api/v1/tts/edge`,
              {
                text: ch.text,
                voice: chunkVoice,
                rate: ch.rateStr,
                pitch: chunkPitch,
                prefer_local: preferLocal,
                ...(forceSkipTier ? { force_skip_tier: forceSkipTier } : {}),
              },
              { timeout: 22000, headers }
            );
            if (res.data?.audio_base64) {
              const payload: SynthChunkResult = {
                audioBase64: res.data.audio_base64 as string,
                rawMeta: (res.data.metadata || []) as any[],
                durationMs: Number(res.data.duration_ms) || 0,
                engine: (res.data.boundary_mode || "kokoro:ngoc_huyen") as string,
                fromPrewarm: false,
              };
              if (!forceSkipTier) {
                try {
                  await fs.promises.mkdir(cacheDir, { recursive: true });
                  const tmpPath = `${ckPath}.${process.pid}.${Date.now()}.tmp`;
                  await fs.promises.writeFile(tmpPath, JSON.stringify(payload), "utf-8");
                  await fs.promises.rename(tmpPath, ckPath);
                } catch {}
              }
              return payload;
            }
          } catch (err: any) {
            if (err?.code === "ERR_CANCELED") {
              return {
                audioBase64: null,
                rawMeta: [],
                durationMs: 0,
                engine: "aborted",
                fromPrewarm: false,
              };
            }
            console.warn(`[Audio V9.1 chunk ${idx}/${totalChunks}]:`, err?.message);
          }
          return {
            audioBase64: null,
            rawMeta: [],
            durationMs: 0,
            engine: "failed",
            fromPrewarm: false,
          };
        })();

        if (!forceSkipTier) INFLIGHT_CHUNKS.set(ckKey, jobPromise);
        try {
          return await jobPromise;
        } finally {
          if (!forceSkipTier) INFLIGHT_CHUNKS.delete(ckKey);
        }
      };

      // Chế độ Pre-warm: sinh & cache Chunk 0 tức thì, trả kèm inline audio cho Blob URL RAM trình duyệt (<15ms Play!) + làm nóng ngầm Chunk 1
      if (isPrewarm) {
        const c0 = await synthOne(0);
        if (c0.audioBase64 && totalChunks > 1) {
          void synthOne(1).catch(() => {});
        }
        return NextResponse.json({
          status: c0.audioBase64 ? "WARMED" : "SKIPPED",
          voice: targetVoice,
          lang: detectedLang,
          engine: c0.engine,
          cached: c0.fromPrewarm,
          emotion: chunks[0].emotionLabel,
          ...(isInlinePrewarm && c0.audioBase64
            ? {
                chunk0: {
                  chunkIndex: 0,
                  totalChunks,
                  audio: c0.audioBase64,
                  metadata: c0.rawMeta,
                  durationMs: c0.durationMs,
                  baseOffset: 0,
                  failed: false,
                  voice: targetVoice,
                  lang: detectedLang,
                  engine: c0.engine,
                  emotion: chunks[0].emotionId,
                  emotionLabel: chunks[0].emotionLabel,
                  clientVolume: chunks[0].clientVolume,
                  chunkText: chunks[0].text,
                },
              }
            : {}),
        });
      }

      const streamAbort = new AbortController();
      request.signal.addEventListener("abort", () => streamAbort.abort(), { once: true });

      const stream = new ReadableStream({
        async start(controller) {
          const encoder = new TextEncoder();
          let baseOffsetMs = 0;
          const cacheLines: string[] = [];
          let allSucceeded = true;

          // Tính chính xác baseOffsetMs cho mọi chunk trước startFromChunk (hỗ trợ cả Chunk 1 prewarm lẫn Hot-Swap đổi giọng giữa chương tại bất kỳ chunk k nào!)
          const firstIdx = Math.min(startFromChunk, totalChunks);
          for (let prev = 0; prev < firstIdx; prev++) {
            const prevPath = path.join(cacheDir, `ck_${getChunkCacheKey(prev)}.json`);
            let prevDur = 0;
            if (fs.existsSync(prevPath)) {
              try {
                const prevCached = JSON.parse(fs.readFileSync(prevPath, "utf-8"));
                prevDur = Number(prevCached?.durationMs) || 0;
              } catch {}
            }
            baseOffsetMs += prevDur > 0 ? prevDur : Math.max(1000, chunks[prev].text.length * 65);
          }

          const emitChunk = (
            i: number,
            result: Awaited<ReturnType<typeof synthOne>>
          ) => {
            if (streamAbort.signal.aborted) return;
            const ch = chunks[i];
            const { audioBase64, rawMeta, durationMs, engine: usedEngine } = result;
            if (!audioBase64) allSucceeded = false;

            const shiftedMeta = rawMeta.map((m) => ({
              ...m,
              offset: baseOffsetMs + (Number(m.offset) || 0),
            }));

            const line =
              JSON.stringify({
                chunkIndex: i,
                totalChunks,
                audio: audioBase64 || "",
                metadata: shiftedMeta,
                durationMs: durationMs > 0 ? durationMs : Math.max(1000, ch.text.length * 65),
                baseOffset: baseOffsetMs,
                failed: !audioBase64,
                voice: targetVoice,
                lang: detectedLang,
                engine: usedEngine,
                emotion: ch.emotionId,
                emotionLabel: ch.emotionLabel,
                clientVolume: ch.clientVolume,
                chunkText: ch.text,
              }) + "\n";

            cacheLines.push(line);
            try {
              controller.enqueue(encoder.encode(line));
            } catch {
              streamAbort.abort();
            }
            baseOffsetMs += durationMs > 0 ? durationMs : Math.max(1000, ch.text.length * 65);
          };

          if (firstIdx < totalChunks && !streamAbort.signal.aborted) {
            const firstResult = await synthOne(firstIdx, streamAbort.signal);
            if (!streamAbort.signal.aborted) {
              emitChunk(firstIdx, firstResult);
            }

            if (preferLocal) {
              // Với ONNX cục bộ (nhanh gấp 5-7x thời gian thực): chạy tuần tự 1-1 để tại mọi thời điểm chỉ có tối đa 1 job CPU -> đổi giọng giữa chừng phản hồi tức thì ~1.2-2.0s!
              for (let i = firstIdx + 1; i < totalChunks; i++) {
                if (streamAbort.signal.aborted) break;
                const result = await synthOne(i, streamAbort.signal);
                if (streamAbort.signal.aborted) break;
                emitChunk(i, result);
              }
            } else {
              // Với mạng online (Edge-TTS): giữ lookahead 1 chunk để bù độ trễ mạng
              const inflight = new Map<number, Promise<Awaited<ReturnType<typeof synthOne>>>>();
              if (firstIdx + 1 < totalChunks && !streamAbort.signal.aborted) {
                inflight.set(firstIdx + 1, synthOne(firstIdx + 1, streamAbort.signal));
              }

              for (let i = firstIdx + 1; i < totalChunks; i++) {
                if (streamAbort.signal.aborted) break;

                const result = await (inflight.get(i) || synthOne(i, streamAbort.signal));
                inflight.delete(i);
                if (streamAbort.signal.aborted) break;
                emitChunk(i, result);

                const nextIdx = i + 1;
                if (nextIdx < totalChunks && !inflight.has(nextIdx) && !streamAbort.signal.aborted) {
                  inflight.set(nextIdx, synthOne(nextIdx, streamAbort.signal));
                }
              }
            }
          }

          // Lưu full disk cache nếu stream đủ từ Chunk 0 đến hết và không bị lỗi/hủy
          if (
            startFromChunk === 0 &&
            !forceSkipTier &&
            !streamAbort.signal.aborted &&
            allSucceeded &&
            cacheLines.length === totalChunks
          ) {
            try {
              if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });
              fs.writeFileSync(cachePath, cacheLines.join(""), "utf-8");
            } catch {}
          }

          try {
            controller.close();
          } catch {}
        },
        cancel() {
          streamAbort.abort();
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "application/x-ndjson",
          "Cache-Control": "no-cache",
          "X-Audio-Cache": fs.existsSync(chunk0CachePath) ? "PARTIAL-PREWARM" : "MISS",
          "X-Audio-Voice": targetVoice,
          "X-Audio-Lang": detectedLang,
        },
      });
    }

    // 3. Fallback an toàn nếu ai-service (:8001) chưa chạy -> gọi FPT.AI v5
    if (isPrewarm) {
      return NextResponse.json({ status: "AI_OFFLINE" }, { status: 200 });
    }
    const fallbackFptUrl = await synthesizeWithFPT(safeText, spd);
    if (fallbackFptUrl) {
      const line =
        JSON.stringify({
          chunkIndex: 0,
          totalChunks: 1,
          audio: fallbackFptUrl,
          metadata: [],
          baseOffset: 0,
          failed: false,
          voice: "fpt:banmai",
          lang: detectedLang,
          engine: "fpt:banmai",
          emotion: chunks[0].emotionId,
          emotionLabel: chunks[0].emotionLabel,
          clientVolume: chunks[0].clientVolume,
        }) + "\n";
      return new Response(line, {
        headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache" },
      });
    }

    return NextResponse.json(
      { error: "AI Audio Service (:8001) chưa khởi động. Vui lòng chạy run_ai_service.bat." },
      { status: 503 }
    );
  } catch (error: any) {
    console.error("[Audio Route Error]:", error);
    return NextResponse.json({ error: "Lỗi máy chủ khi tạo âm thanh, vui lòng thử lại." }, { status: 500 });
  }
}
