import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { askGemini } from "@/lib/gemini";
import { SmartFreeTranslator } from "@/lib/manga-translator/nmt-translator";
import {
  detectLanguageQuick,
  getLanguageMeta,
  TranslateBreakdownData,
  TranslateTone,
} from "@/lib/translate-utils";

export const dynamic = "force-dynamic";

const TONE_PROMPTS: Record<TranslateTone, string> = {
  natural: "văn phong tự nhiên, đời thường, dễ hiểu",
  literary: "văn phong văn học/tiểu thuyết giàu cảm xúc, trôi chảy, giữ sắc thái nhân vật",
  formal: "văn phong lịch sự, trang trọng, chuyên nghiệp",
  slang: "giữ đúng tinh thần từ lóng/thành ngữ/văn hóa truyện (Nhật/Trung/Hàn/Anh) và giải thích ngắn trong ngoặc nếu cần",
};

function extractJsonObject(raw: string): any | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function sanitizeBreakdown(raw: any): TranslateBreakdownData | null {
  if (!raw || typeof raw !== "object") return null;
  const phonetic = typeof raw.phonetic === "string" ? raw.phonetic.trim() : "";
  const partOfSpeech = typeof raw.partOfSpeech === "string" ? raw.partOfSpeech.trim() : "";
  const definitions = Array.isArray(raw.definitions)
    ? raw.definitions.filter((d: unknown) => typeof d === "string" && d.trim()).slice(0, 5)
    : [];
  const breakdown = Array.isArray(raw.breakdown)
    ? raw.breakdown
        .filter((b: any) => b && typeof b.segment === "string" && b.segment.trim())
        .slice(0, 12)
        .map((b: any) => ({
          segment: String(b.segment).trim(),
          reading: typeof b.reading === "string" ? b.reading.trim() : undefined,
          role: typeof b.role === "string" ? b.role.trim() : "Cụm từ",
          meaning: typeof b.meaning === "string" ? b.meaning.trim() : "",
        }))
    : [];
  const examples = Array.isArray(raw.examples)
    ? raw.examples
        .filter((e: any) => e && typeof e.source === "string" && typeof e.target === "string")
        .slice(0, 3)
        .map((e: any) => ({
          source: String(e.source).trim(),
          target: String(e.target).trim(),
        }))
    : [];
  const pronunciationTip =
    typeof raw.pronunciationTip === "string" ? raw.pronunciationTip.trim() : "";

  if (!phonetic && definitions.length === 0 && breakdown.length === 0 && examples.length === 0) {
    return null;
  }

  return {
    phonetic,
    partOfSpeech,
    definitions,
    breakdown,
    examples,
    pronunciationTip,
  };
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(`tr-text:${getClientIp(req)}`, 45, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Bạn thao tác dịch quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const rawSource = typeof body?.sourceLang === "string" ? body.sourceLang : "auto";
    const targetLang = typeof body?.targetLang === "string" ? body.targetLang : "vi";
    const mode: "fast" | "ai" = body?.mode === "ai" ? "ai" : "fast";
    const tone: TranslateTone =
      body?.tone && body.tone in TONE_PROMPTS ? (body.tone as TranslateTone) : "natural";
    const includeBreakdown = Boolean(body?.includeBreakdown);

    if (!text) {
      return NextResponse.json({ error: "Vui lòng nhập văn bản cần dịch." }, { status: 400 });
    }
    if (text.length > 5000) {
      return NextResponse.json(
        { error: "Văn bản vượt quá giới hạn 5.000 ký tự mỗi lượt dịch." },
        { status: 400 }
      );
    }

    const detectedSourceLang = rawSource === "auto" ? detectLanguageQuick(text) : rawSource;
    const sourceMeta = getLanguageMeta(detectedSourceLang);
    const targetMeta = getLanguageMeta(targetLang);

    // 1. Nhanh (NMT) — mặc định khi gõ tự động, 0 tốn quota Gemini
    let translatedText = "";
    let usedMode: "fast" | "ai" = mode;
    let breakdown: TranslateBreakdownData | null = null;

    if (detectedSourceLang.toLowerCase() === targetLang.toLowerCase() && !includeBreakdown) {
      return NextResponse.json({
        translatedText: text,
        detectedSourceLang,
        targetLang,
        mode: "fast",
        breakdown: null,
      });
    }

    // Nếu yêu cầu chế độ AI hoặc Giải phẫu câu (chỉ gọi Gemini cho đoạn <= 2500 ký tự)
    if ((mode === "ai" || includeBreakdown) && text.length <= 2500) {
      try {
        if (includeBreakdown) {
          const prompt = `Bạn là chuyên gia ngôn ngữ học & huấn luyện phát âm.
Hãy dịch và giải phẫu đoạn văn bản sau từ ${sourceMeta.label} (${sourceMeta.code}) sang ${targetMeta.label} (${targetMeta.code}) theo ${TONE_PROMPTS[tone]}.

Văn bản nguồn:
"""
${text}
"""

Trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm markdown, không giải thích ngoài JSON) theo đúng schema sau:
{
  "translatedText": "Bản dịch hoàn chỉnh sang ${targetMeta.label}",
  "phonetic": "Phiên âm chuẩn của văn bản nguồn (IPA cho tiếng Anh/Pháp/Đức/Tây Ban Nha, Romaji + Hiragana cho tiếng Nhật, Pinyin cho tiếng Trung, Romanization cho tiếng Hàn/Thái/Nga; nếu nguồn là tiếng Việt thì ghi phiên âm của bản dịch đích)",
  "partOfSpeech": "Từ loại hoặc loại câu (vd: Danh từ, Cụm động từ, Câu trần thuật...)",
  "definitions": ["Nghĩa chính / sắc thái 1", "Nghĩa mở rộng / cách dùng 2 (nếu có)"],
  "breakdown": [
    { "segment": "Cụm từ gốc", "reading": "Phiên âm ngắn (nếu có)", "role": "Vai trò ngữ pháp (Chủ ngữ/Động từ/Trợ từ/Cụm danh từ...)", "meaning": "Nghĩa tiếng Việt ngắn gọn" }
  ],
  "examples": [
    { "source": "Câu ví dụ thực tế 1 bằng ngôn ngữ nguồn", "target": "Dịch sang ${targetMeta.label}" },
    { "source": "Câu ví dụ thực tế 2 bằng ngôn ngữ nguồn", "target": "Dịch sang ${targetMeta.label}" }
  ],
  "pronunciationTip": "1-2 câu mẹo phát âm trọng âm/nối âm/âm cuối bằng tiếng Việt dễ nhớ cho người Việt"
}`;
          const rawAi = await askGemini(prompt);
          const parsed = extractJsonObject(rawAi);
          if (parsed && typeof parsed.translatedText === "string" && parsed.translatedText.trim()) {
            translatedText = parsed.translatedText.trim();
            breakdown = sanitizeBreakdown(parsed);
            usedMode = "ai";
          }
        } else {
          const prompt = `Dịch chính xác đoạn văn bản sau từ ${sourceMeta.label} sang ${targetMeta.label} theo ${TONE_PROMPTS[tone]}. Giữ nguyên xuống dòng. Chỉ trả về đúng bản dịch, không thêm lời giải thích:\n\n${text}`;
          const rawAi = await askGemini(prompt);
          if (rawAi && rawAi.trim()) {
            translatedText = rawAi.trim();
            usedMode = "ai";
          }
        }
      } catch (aiErr) {
        console.warn("[translate/text] Gemini fallback to NMT:", (aiErr as Error)?.message);
      }
    }

    // Fallback hoặc chế độ Fast NMT ([V18-Fix3] Tự fallback sang Gemini nếu toàn bộ NMT bị 429)
    if (!translatedText) {
      try {
        const paragraphs = text.split(/\n+/);
        const translatedParas = await SmartFreeTranslator.translateTexts(
          paragraphs,
          rawSource === "auto" ? "auto" : detectedSourceLang,
          targetLang
        );
        translatedText = translatedParas.join("\n");
        usedMode = "fast";
      } catch (nmtErr) {
        console.warn("[translate/text] NMT failed, falling back to Gemini:", (nmtErr as Error)?.message);
        const prompt = `Dịch chính xác đoạn văn bản sau từ ${sourceMeta.label} sang ${targetMeta.label} theo ${TONE_PROMPTS[tone]}. Giữ nguyên xuống dòng. Chỉ trả về đúng bản dịch, không thêm lời giải thích:\n\n${text}`;
        const rawAi = await askGemini(prompt);
        if (rawAi && rawAi.trim()) {
          translatedText = rawAi.trim();
          usedMode = "ai";
        } else {
          throw nmtErr;
        }
      }
    }

    return NextResponse.json({
      translatedText,
      detectedSourceLang,
      targetLang,
      mode: usedMode,
      breakdown,
    });
  } catch (error) {
    console.error("[translate/text] Error:", error);
    return NextResponse.json(
      { error: "Không thể dịch văn bản lúc này. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}
