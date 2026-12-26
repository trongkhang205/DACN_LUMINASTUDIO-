import { NextResponse } from "next/server";
import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  DEFAULT_NARRATOR_VOICE,
  KOKORO_VOICE_IDS,
  analyzeLineContextPacing,
  getKokoroVoiceMeta,
  normalizeTextForVietnameseSpeech,
} from "@/lib/studio/dubbing";
import { dubbingLanguage, getLanguageMeta, supportsLocalSpeech } from "@/lib/translate-utils";

const MAX_DUB_DISK_CACHE_FILES = 500;
let lastDubCachePruneAt = 0;

function pruneDubDiskCacheIfNeeded(cacheDir: string) {
  const now = Date.now();
  if (now - lastDubCachePruneAt < 10 * 60_000) return;
  lastDubCachePruneAt = now;
  try {
    if (!fs.existsSync(cacheDir)) return;
    const files = fs
      .readdirSync(cacheDir)
      .filter((f) => f.startsWith("dub2_") && f.endsWith(".json"))
      .map((f) => {
        const full = path.join(cacheDir, f);
        const st = fs.statSync(full);
        return { full, mtime: st.mtimeMs };
      });
    if (files.length <= MAX_DUB_DISK_CACHE_FILES) return;
    files.sort((a, b) => a.mtime - b.mtime);
    const toRemove = files.slice(0, files.length - Math.floor(MAX_DUB_DISK_CACHE_FILES * 0.8));
    for (const item of toRemove) {
      try {
        fs.unlinkSync(item.full);
      } catch {}
    }
  } catch {}
}

export const dynamic = "force-dynamic";

const DubbingRequestSchema = z.object({
  language: z.string().trim().max(16).optional(),
  text: z.string().trim().min(1, "Thiếu lời thoại cần lồng tiếng.").max(650),
  voiceId: z.string().trim().optional(),
  engine: z.enum(["edge", "kokoro"]).optional().default("edge"),
  gender: z.enum(["male", "female"]).optional(),
  isNarrator: z.boolean().optional(),
  speed: z.number().min(0.75).max(1.35).optional().default(1.0),
  shape: z
    .enum(["oval", "shout", "whisper", "thought", "caption", "narration"])
    .optional()
    .default("oval"),
  breathCue: z
    .enum(["inhale_pause", "panting_fast", "calm_exhale", "whisper", "shout_impact", "tense_low", "normal"])
    .optional(),
  strictEngine: z.boolean().optional().default(false),
});

function buildExpressiveProsody(
  text: string,
  speed: number,
  shape: "oval" | "shout" | "whisper" | "thought" | "caption" | "narration",
  isNarrator: boolean,
  breathCue?: "inhale_pause" | "panting_fast" | "calm_exhale" | "whisper" | "shout_impact" | "tense_low" | "normal"
): { rate: string; pitch: string; pauseAfterMs: number; emotion: string } {
  const pacing = analyzeLineContextPacing(text, shape, false, breathCue);
  let ratePct = Math.round((speed - 1.0) * 100) + pacing.rateOffsetPct;
  let pitchHz = pacing.pitchHz;

  if (isNarrator && pacing.emotion === "calm") {
    ratePct -= 2;
    pitchHz = Math.min(pitchHz, -2);
  }

  ratePct = Math.max(-35, Math.min(45, ratePct));
  pitchHz = Math.max(-6, Math.min(6, Math.round(pitchHz)));

  return {
    rate: `${ratePct >= 0 ? "+" : ""}${ratePct}%`,
    pitch: `${pitchHz >= 0 ? "+" : ""}${pitchHz}Hz`,
    pauseAfterMs: pacing.pauseAfterMs,
    emotion: pacing.emotion,
  };
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(`studio-dub:${getClientIp(req)}`, 120, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          success: false,
          message: `Bạn gọi lồng tiếng quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.`,
        },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = DubbingRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Dữ liệu lồng tiếng không hợp lệ." },
        { status: 400 }
      );
    }

    const { text, speed, shape, engine, strictEngine } = parsed.data;
    const requestedVoice = (parsed.data.voiceId || "").trim();
    const kokoroVoiceId = KOKORO_VOICE_IDS.has(requestedVoice)
      ? requestedVoice
      : DEFAULT_NARRATOR_VOICE;
    const kokoroMeta = getKokoroVoiceMeta(kokoroVoiceId);
    const resolvedGender = parsed.data.gender || kokoroMeta.gender;
    const resolvedIsNarrator =
      parsed.data.isNarrator ?? (shape === "caption" || shape === "narration" || kokoroVoiceId === DEFAULT_NARRATOR_VOICE);

    // [V37-A08] Tự động nhận diện ngôn ngữ câu thoại để đổi sang giọng Edge Neural bản ngữ (en/ja/ko/zh/fr/de/es/th/ru/id) thay vì khóa cứng vi-VN!
    const detectedLang = dubbingLanguage(text, parsed.data.language);
    const isForeignLang = detectedLang !== "vi";
    const synthText = isForeignLang ? text : normalizeTextForVietnameseSpeech(text);
    const langMeta = getLanguageMeta(detectedLang);
    const useEdge = engine === "edge" || !supportsLocalSpeech(detectedLang);
    const targetVoice = isForeignLang
      ? resolvedGender === "female" && !resolvedIsNarrator
        ? langMeta.defaultFemaleVoice
        : langMeta.defaultMaleVoice
      : useEdge
        ? resolvedGender === "female" && !resolvedIsNarrator
          ? "vi-VN-HoaiMyNeural"
          : "vi-VN-NamMinhNeural"
        : kokoroVoiceId;

    const { rate, pitch, pauseAfterMs, emotion } = buildExpressiveProsody(
      text,
      speed,
      shape,
      resolvedIsNarrator,
      parsed.data.breathCue
    );

    const cacheDir = path.join(process.cwd(), "public", "audio", "cache");
    const hash = crypto
      .createHash("sha256")
      .update(`studio-dub-v3|${engine}|${targetVoice}|${rate}|${pitch}|${synthText}`)
      .digest("hex")
      .slice(0, 24);
    const cacheFile = path.join(cacheDir, `dub2_${hash}.json`);

    if (fs.existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf-8"));
        if (cached?.audioBase64) {
          return NextResponse.json({
            success: true,
            audioBase64: cached.audioBase64,
            voiceId: targetVoice,
            engine,
            emotion,
            pauseAfterMs,
            provider: cached.provider || targetVoice,
            durationMs: cached.durationMs || 0,
            cached: true,
          });
        }
      } catch {
        // cache corrupted -> re-synthesize
      }
    }

    const aiServiceUrl = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
      .replace("://localhost:", "://127.0.0.1:")
      .replace(/\/+$/, "");
    const headers = process.env.AI_SERVICE_SECRET
      ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
      : undefined;

    const trySynth = async (voice: string, preferLocal: boolean) => {
      const res = await axios.post(
        `${aiServiceUrl}/api/v1/tts/edge`,
        {
          text: synthText,
          voice,
          rate,
          pitch,
          prefer_local: preferLocal,
        },
        { timeout: preferLocal ? 28_000 : 18_000, headers, signal:req.signal }
      );
      if (res.data?.audio_base64) {
        return {
          audioBase64: String(res.data.audio_base64),
          provider: String(res.data.boundary_mode || voice),
          durationMs: Number(res.data.duration_ms || 0),
          voiceUsed: voice,
        };
      }
      return null;
    };

    try {
      let synthResult = await trySynth(targetVoice, !useEdge);
      // Nếu Edge Neural mất mạng hoặc timeout -> chỉ hạ cánh sang Kokoro-VI nếu đúng Tiếng Việt!
      if (!synthResult && useEdge && !isForeignLang) {
        synthResult = await trySynth(kokoroVoiceId, true);
      }

      if (synthResult?.audioBase64) {
        try {
          if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });
          fs.writeFileSync(
            cacheFile,
            JSON.stringify({
              audioBase64: synthResult.audioBase64,
              provider: synthResult.provider,
              durationMs: synthResult.durationMs,
            }),
            "utf-8"
          );
          pruneDubDiskCacheIfNeeded(cacheDir);
        } catch {
          // ignore disk cache errors
        }

        return NextResponse.json({
          success: true,
          audioBase64: synthResult.audioBase64,
          voiceId: synthResult.voiceUsed,
          engine,
          emotion,
          pauseAfterMs,
          provider: synthResult.provider,
          durationMs: synthResult.durationMs,
          cached: false,
        });
      }
    } catch (err) {
      console.warn(
        "[studio/dubbing] TTS unavailable, falling back to browser speech:",
        (err as Error)?.message
      );
    }

    if (strictEngine) {
      return NextResponse.json(
        {
          success: false,
          code: "TTS_SERVICE_UNAVAILABLE",
          message: "Không kết nối được dịch vụ giọng đọc (:8001). Bạn vẫn có thể đọc chữ hoặc đổi sang giọng Trình duyệt.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      fallback: "browser",
      voiceId: targetVoice,
      engine,
      emotion,
      pauseAfterMs,
      provider: "browser-speech",
      cached: false,
    });
  } catch (error) {
    console.error("[studio/dubbing] Error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tổng hợp giọng lồng tiếng lúc này." },
      { status: 500 }
    );
  }
}
