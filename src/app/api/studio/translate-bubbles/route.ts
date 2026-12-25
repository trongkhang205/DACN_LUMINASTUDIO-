import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { askGemini } from "@/lib/gemini";
import { checkRateLimit } from "@/lib/rate-limit";
import { extractJsonObject } from "@/lib/studio/comic-ai";
import { SmartFreeTranslator } from "@/lib/manga-translator/nmt-translator";
import { z } from "zod";

const LANG_LABELS: Record<string, string> = {
  auto: "Auto-detect",
  vi: "Vietnamese (Tiếng Việt)",
  en: "English",
  ja: "Japanese (日本語)",
  ko: "Korean (한국어)",
  zh: "Simplified Chinese (简体中文)",
  "zh-CN": "Simplified Chinese (简体中文)",
  "zh-TW": "Traditional Chinese (繁體中文)",
  fr: "French (Français)",
  de: "German (Deutsch)",
  es: "Spanish (Español)",
  ru: "Russian (Русский)",
  th: "Thai (ภาษาไทย)",
  id: "Indonesian (Bahasa Indonesia)",
};

const TranslateBubblesSchema = z.object({
  bubbles: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().max(600),
        speaker: z.string().max(80).optional(),
      })
    )
    .min(1)
    .max(60),
  sourceLang: z.string().default("auto"),
  targetLang: z.string().min(2).max(16).default("en"),
  storyId: z.string().optional(),
});

/**
 * POST /api/studio/translate-bubbles
 * Dịch trực tiếp các bóng thoại hiện có trên Studio Canvas sang ngôn ngữ đích đã chọn
 * (Hoạt động cho cả Truyện Tranh AI sinh ra không có chữ in sẵn LẪN Manga thật sau khi người dùng đã chỉnh sửa/thêm thoại!).
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập để dịch lời thoại." }, { status: 401 });
    }

    const rl = checkRateLimit(`studio-tr-bubbles:${userId}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Thao tác quá nhanh, vui lòng thử lại sau ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const parsed = TranslateBubblesSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Danh sách bóng thoại cần dịch không hợp lệ." },
        { status: 400 }
      );
    }

    const { bubbles, sourceLang, targetLang, storyId } = parsed.data;
    const nonEmpty = bubbles.filter((b) => b.text.trim().length > 0);
    if (nonEmpty.length === 0) {
      return NextResponse.json(
        { success: false, message: "Các bóng thoại đang trống, hãy nhập nội dung trước khi dịch." },
        { status: 400 }
      );
    }

    let glossaryLines = "";
    if (storyId) {
      try {
        const glossary = await prisma.storyGlossary.findMany({
          where: { storyId },
          take: 30,
        });
        if (glossary.length > 0) {
          glossaryLines =
            "TỪ ĐIỂN THUẬT NGỮ BỘ TRUYỆN:\n" +
            glossary.map((g) => `- ${g.sourceTerm} => ${g.targetTerm}`).join("\n");
        }
      } catch {
        // ignore optional glossary
      }
    }

    const srcLabel = LANG_LABELS[sourceLang] || sourceLang;
    const tgtLabel = LANG_LABELS[targetLang] || targetLang;

    const inputPayload = nonEmpty.map((b, idx) => ({
      i: idx + 1,
      id: b.id,
      ...(b.speaker ? { speaker: b.speaker.trim() } : {}),
      text: b.text.trim(),
    }));

    const prompt = [
      `You are a professional Manga/Manhwa/Comic dialogue translator.`,
      `Translate EVERY comic speech bubble below from ${srcLabel} into natural, concise, punchy ${tgtLabel}.`,
      glossaryLines,
      ``,
      `RULES:`,
      `1. Return ONLY valid JSON matching the exact schema below — NO markdown explanation outside JSON.`,
      `2. Keep the exact same "id" for every item and translate 100% into ${tgtLabel} (NEVER leave text in the original language unless it is a proper noun).`,
      `3. Use each bubble's "speaker" (if provided) to maintain consistent character voice and natural pronouns across the page (especially Vietnamese xưng hô).`,
      `4. Keep comic dialogue short and natural so it fits cleanly inside speech bubbles.`,
      ``,
      `INPUT BUBBLES:`,
      JSON.stringify(inputPayload, null, 2),
      ``,
      `OUTPUT JSON FORMAT:`,
      `{`,
      `  "translations": [`,
      `    { "id": "bubble_id", "translatedText": "Translated comic dialogue in ${tgtLabel}" }`,
      `  ]`,
      `}`,
    ]
      .filter(Boolean)
      .join("\n");

    const mapped = new Map<string, string>();
    let usedEngine: "ai" | "nmt_fallback" = "ai";

    try {
      const raw = await askGemini(prompt, [], {
        temperature: 0.25,
        maxOutputTokens: Math.min(2400, Math.max(400, nonEmpty.length * 140)),
        targetLang,
      });

      const parsedObj = extractJsonObject(raw);
      const arr = Array.isArray(parsedObj?.translations)
        ? parsedObj.translations
        : Array.isArray(parsedObj)
        ? (parsedObj as unknown[])
        : null;

      if (arr) {
        for (let i = 0; i < arr.length; i++) {
          const item = arr[i] as Record<string, unknown> | null;
          if (!item) continue;
          const id = typeof item.id === "string" ? item.id : nonEmpty[i]?.id;
          const translated =
            typeof item.translatedText === "string"
              ? item.translatedText.trim()
              : typeof item.translated === "string"
              ? item.translated.trim()
              : typeof item.text === "string"
              ? item.text.trim()
              : "";
          if (id && translated) {
            mapped.set(id, translated);
          }
        }
      }

      // Fallback tuyến tính nếu model trả về dạng từng dòng đánh số
      if (mapped.size === 0 && raw) {
        const lines = raw
          .split(/\r?\n/)
          .map((l) => l.replace(/^\s*(?:\d+[.):-]\s*|[-*]\s*)/, "").replace(/^["']|["']$/g, "").trim())
          .filter(Boolean);
        if (lines.length >= nonEmpty.length) {
          nonEmpty.forEach((b, idx) => {
            if (lines[idx]) mapped.set(b.id, lines[idx]);
          });
        }
      }
    } catch (aiErr) {
      console.warn("[API Studio Translate Bubbles] AI failed, falling back to SmartFreeTranslator:", (aiErr as Error)?.message);
    }

    // [V37-A11] Dự phòng tự động sang SmartFreeTranslator (NMT) cho các bóng thoại chưa dịch được (tránh chết 502)
    const missingBubbles = nonEmpty.filter((b) => !mapped.has(b.id));
    if (missingBubbles.length > 0) {
      try {
        const nmtResults = await SmartFreeTranslator.translateTexts(
          missingBubbles.map((b) => b.text.trim()),
          sourceLang,
          targetLang
        );
        missingBubbles.forEach((b, idx) => {
          const tr = (nmtResults[idx] || "").trim();
          if (tr) mapped.set(b.id, tr);
        });
        if (mapped.size > 0 && missingBubbles.length === nonEmpty.length) {
          usedEngine = "nmt_fallback";
        }
      } catch (nmtErr) {
        console.warn("[API Studio Translate Bubbles] NMT fallback failed:", (nmtErr as Error)?.message);
      }
    }

    if (mapped.size === 0) {
      return NextResponse.json(
        { success: false, message: "Chưa thể dịch các bóng thoại lúc này, vui lòng thử lại sau ít giây." },
        { status: 502 }
      );
    }

    const translations = bubbles.map((b) => ({
      id: b.id,
      translatedText: mapped.get(b.id) ?? b.text,
    }));

    return NextResponse.json({
      success: true,
      engine: usedEngine,
      sourceLang,
      targetLang,
      translatedCount: mapped.size,
      translations,
    });
  } catch (err) {
    console.error("[API Studio Translate Bubbles] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: "Lỗi máy chủ khi dịch bóng thoại.",
      },
      { status: 500 }
    );
  }
}
