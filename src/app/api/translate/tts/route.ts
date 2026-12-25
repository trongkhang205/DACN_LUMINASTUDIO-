import { NextResponse } from "next/server";
import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { dubbingLanguage, getLanguageMeta, supportsLocalSpeech } from "@/lib/translate-utils";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(`tr-tts:${getClientIp(req)}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Bạn nghe phát âm quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const rawText = typeof body?.text === "string" ? body.text.trim() : "";
    const reqLang = typeof body?.lang === "string" ? body.lang : "auto";
    const speedMode = body?.speed === "slow" ? "slow" : "normal";
    const gender: "female" | "male" = body?.gender === "male" ? "male" : "female";

    if (!rawText) {
      return NextResponse.json({ error: "Thiếu văn bản cần phát âm." }, { status: 400 });
    }

    const safeText = rawText.slice(0, 650);
    const resolvedLang = dubbingLanguage(safeText, reqLang);
    const langMeta = getLanguageMeta(resolvedLang);
    const targetVoice =
      gender === "male" ? langMeta.defaultMaleVoice : langMeta.defaultFemaleVoice;
    const rateStr = speedMode === "slow" ? "-28%" : "+0%";
    const preferLocal = supportsLocalSpeech(langMeta.code);

    const cacheDir = path.join(process.cwd(), "public", "audio", "cache");
    const hash = crypto
      .createHash("sha256")
      .update(`tr-tts-v2|${targetVoice}|${rateStr}|${safeText}`)
      .digest("hex")
      .slice(0, 24);
    const cacheFile = path.join(cacheDir, `tr_${hash}.json`);

    if (fs.existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf-8"));
        if (cached?.audioBase64) {
          return NextResponse.json({
            audioBase64: cached.audioBase64,
            voice: targetVoice,
            lang: langMeta.code,
            speechLocale: langMeta.speechLocale,
            cached: true,
          });
        }
      } catch {}
    }

    const aiServiceUrl = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
      .replace("://localhost:", "://127.0.0.1:")
      .replace(/\/+$/, "");
    const headers = process.env.AI_SERVICE_SECRET
      ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
      : undefined;

    try {
      const res = await axios.post(
        `${aiServiceUrl}/api/v1/tts/edge`,
        {
          text: safeText,
          voice: targetVoice,
          rate: rateStr,
          pitch: "+0Hz",
          prefer_local: preferLocal,
        },
        { timeout: 18000, headers }
      );

      if (res.data?.audio_base64) {
        try {
          if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });
          fs.writeFileSync(
            cacheFile,
            JSON.stringify({ audioBase64: res.data.audio_base64 }),
            "utf-8"
          );
        } catch {}

        return NextResponse.json({
          audioBase64: res.data.audio_base64,
          voice: targetVoice,
          lang: langMeta.code,
          speechLocale: langMeta.speechLocale,
          cached: false,
        });
      }
    } catch (err) {
      console.warn("[translate/tts] AI TTS unavailable, instructing browser fallback:", (err as Error)?.message);
    }

    return NextResponse.json({
      fallback: "browser",
      lang: langMeta.code,
      speechLocale: langMeta.speechLocale,
      rate: speedMode === "slow" ? 0.72 : 1.0,
    });
  } catch (error) {
    console.error("[translate/tts] Error:", error);
    return NextResponse.json({ error: "Không thể tổng hợp giọng đọc." }, { status: 500 });
  }
}
