import {checkTranslation,paragraphs} from "@/lib/translation-quality";
import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { askGemini, hasUnexpectedHanziLeak } from "@/lib/gemini";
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
    let provider = "";
    const onProvider = (name:string) => { provider = name; };
    let translatedText = "";
    let usedMode: "fast" | "ai" = mode;
    let breakdown: TranslateBreakdownData | null = null;

    if (detectedSourceLang.toLowerCase() === targetLang.toLowerCase() && !includeBreakdown) {
      return NextResponse.json({
        translatedText: text,
        detectedSourceLang,
        targetLang,
        mode: "fast", provider: "source", reason: "SAME_LANGUAGE",
        breakdown: null,
      });
    }

    // Nếu yêu cầu chế độ AI hoặc Giải phẫu câu (chỉ gọi AI cho đoạn <= 2500 ký tự)
    if ((mode === "ai" || includeBreakdown) && text.length <= 2500) {
      try {
        if (includeBreakdown) {
          const sysBreakdown = `Bạn là chuyên gia ngôn ngữ học & huấn luyện phát âm đa ngôn ngữ.
Hãy dịch và giải phẫu đoạn văn bản từ ${sourceMeta.label} (${sourceMeta.code}) sang ${targetMeta.label} (${targetMeta.code}) theo ${TONE_PROMPTS[tone]}.
Trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm markdown, không giải thích ngoài JSON) theo đúng schema sau:
{
  "translatedText": "Bản dịch hoàn chỉnh sang ${targetMeta.label}",
  "phonetic": "Phiên âm chuẩn của văn bản nguồn (IPA cho tiếng Anh/Pháp/Đức/Tây Ban Nha, Romaji + Hiragana cho tiếng Nhật, Pinyin có dấu thanh cho tiếng Trung, Romanization cho tiếng Hàn/Thái/Nga; nếu nguồn là tiếng Việt thì ghi phiên âm của bản dịch đích). TUYỆT ĐỐI KHÔNG chép lại nguyên văn bản dịch tiếng Việt vào phonetic!",
  "partOfSpeech": "Từ loại hoặc loại câu (vd: Danh từ, Cụm động từ, Câu trần thuật...)",
  "definitions": ["Nghĩa chính / sắc thái 1", "Nghĩa mở rộng / cách dùng 2 (nếu có)"],
  "breakdown": [
    { "segment": "Cụm từ gốc", "reading": "Phiên âm ngắn (IPA/Romaji/Pinyin)", "role": "Vai trò ngữ pháp (Chủ ngữ/Động từ/Trợ từ/Cụm danh từ...)", "meaning": "Nghĩa ngắn gọn" }
  ],
  "examples": [
    { "source": "Câu ví dụ thực tế 1 bằng ngôn ngữ nguồn", "target": "Dịch sang ${targetMeta.label}" },
    { "source": "Câu ví dụ thực tế 2 bằng ngôn ngữ nguồn", "target": "Dịch sang ${targetMeta.label}" }
  ],
  "pronunciationTip": "1-2 câu mẹo phát âm trọng âm/nối âm/âm cuối bằng tiếng Việt dễ nhớ"
}`;
          const isDiffLang = detectedSourceLang.split("-")[0].toLowerCase() !== targetLang.split("-")[0].toLowerCase();
          const breakdownUserPrompt = `Văn bản nguồn (${sourceMeta.label}):\n"""\n${text}\n"""`;
          const rawAi = await askGemini(breakdownUserPrompt, [], {
            onProvider,
            systemPrompt: sysBreakdown,
            maxOutputTokens: 1800,
            validator: (cand) => {
              const p = extractJsonObject(cand);
              if (!p || typeof p.translatedText !== "string" || !p.translatedText.trim()) return false;
              if (hasUnexpectedHanziLeak(p.translatedText, targetLang)) return false;
              const sb = sanitizeBreakdown(p);
              if (!sb || sb.breakdown.length === 0) return false;
              if (isDiffLang && sb.phonetic && sb.phonetic.trim().toLowerCase() === p.translatedText.trim().toLowerCase()) {
                return false;
              }
              return true;
            },
          });
          const parsed = extractJsonObject(rawAi);
          if (parsed && typeof parsed.translatedText === "string" && parsed.translatedText.trim()) {
            translatedText = parsed.translatedText.trim();
            breakdown = sanitizeBreakdown(parsed);
            usedMode = "ai";
          }
        } else {
          const sysTranslate = `Bạn là dịch giả văn học đa ngôn ngữ chuyên nghiệp. Dịch chính xác từ ${sourceMeta.label} sang ${targetMeta.label} theo ${TONE_PROMPTS[tone]}. Giữ nguyên xuống dòng, tuyệt đối không để sót chữ ngoại ngữ gốc, chỉ trả về duy nhất bản dịch hoàn chỉnh không kèm lời giải thích.`;
          const rawAi = await askGemini(text, [], {
            onProvider,
            systemPrompt: sysTranslate,
            targetLang,
            maxOutputTokens: 2048,
          });
          if (rawAi && rawAi.trim()) {
            translatedText = rawAi.trim();
            usedMode = "ai";
          }
        }
      } catch (aiErr) {
        console.warn("[translate/text] AI fallback to NMT:", (aiErr as Error)?.message);
      }
    }

    // Fallback hoặc chế độ Fast NMT ([V37-M22] Bảo toàn đúng khoảng cách đoạn \n\n thay vì gom mất xuống dòng!)
    if (!translatedText) {
      try {
        const rawLines = text.split(/\r?\n/);
        const nonEmptyIndices: number[] = [];
        const nonEmptyTexts: string[] = [];
        rawLines.forEach((line: string, idx: number) => {
          if (line.trim().length > 0) {
            nonEmptyIndices.push(idx);
            nonEmptyTexts.push(line);
          }
        });
        const translatedNonEmpty =
          nonEmptyTexts.length > 0
            ? await SmartFreeTranslator.translateTexts(
                nonEmptyTexts,
                rawSource === "auto" ? "auto" : detectedSourceLang,
                targetLang
              )
            : [];
        if(translatedNonEmpty.length!==nonEmptyTexts.length||translatedNonEmpty.some(s=>!s?.trim())) throw Error("Thiếu dòng dịch.");
        const rebuilt = [...rawLines];
        nonEmptyIndices.forEach((lineIdx, k) => {
          rebuilt[lineIdx] = translatedNonEmpty[k] ?? rawLines[lineIdx];
        });
        translatedText = rebuilt.join("\n");
        usedMode = "fast";
      } catch (nmtErr) {
        console.warn("[translate/text] NMT failed, falling back to Gemini:", (nmtErr as Error)?.message);
        const sysFallback = `Bạn là dịch giả đa ngôn ngữ chuyên nghiệp. Dịch chính xác từ ${sourceMeta.label} sang ${targetMeta.label} theo ${TONE_PROMPTS[tone]}. Giữ nguyên xuống dòng, chỉ trả về đúng bản dịch.`;
        const rawAi = await askGemini(text, [], { onProvider, systemPrompt: sysFallback, targetLang });
        if (rawAi && rawAi.trim()) {
          translatedText = rawAi.trim();
          usedMode = "ai";
        } else {
          throw nmtErr;
        }
      }
    }

    let failed = checkTranslation(paragraphs(text), paragraphs(translatedText), targetLang);
    // [V43.2] Nếu NMT nhanh chỉ bị lọt 1–3 dòng trên đoạn dài, dùng AI vá cục bộ đúng các dòng đó thay vì ném 422 cả đoạn!
    if (failed.length > 0 && failed.length <= 3 && usedMode === "fast") {
      try {
        const srcParas = paragraphs(text);
        const outParas = paragraphs(translatedText);
        if (srcParas.length === outParas.length) {
          const sysRescue = `Bạn là dịch giả đa ngôn ngữ chuyên nghiệp. Dịch chính xác câu sau từ ${sourceMeta.label} sang ${targetMeta.label} theo ${TONE_PROMPTS[tone]}. Giữ đầy đủ sắc thái phủ định, số đếm và đơn vị; tuyệt đối không để sót chữ gốc, chỉ trả về duy nhất 1 đoạn dịch hoàn chỉnh.`;
          for (const idx of failed) {
            const fixed = await askGemini(srcParas[idx], [], {
              onProvider,
              systemPrompt: sysRescue,
              targetLang,
              maxOutputTokens: 600,
            }).catch(() => "");
            if (fixed && fixed.trim()) {
              outParas[idx] = fixed.trim().replace(/\s*\r?\n+\s*/g, " ");
            }
          }
          const rechecked = checkTranslation(srcParas, outParas, targetLang);
          if (rechecked.length === 0) {
            translatedText = outParas.join("\n\n");
            failed = [];
          }
        }
      } catch {
        // Giữ nguyên lỗi 422 bên dưới nếu AI cứu hộ không khả dụng
      }
    }
    if(failed.length) return NextResponse.json({
      error:"Bản dịch thiếu hoặc cần kiểm tra nghĩa. Hãy thử lại các dòng "+failed.map(i=>i+1).join(", ")+".",
      code:"PARTIAL_TRANSLATION",failedIds:failed.map(i=>"line-"+(i+1)),
    },{status:422});
    return NextResponse.json({
      translatedText,
      detectedSourceLang,
      targetLang,
      mode: usedMode,
      provider: usedMode === "ai" ? provider || "ai" : "nmt",
      reason: usedMode === "fast" && (mode === "ai" || includeBreakdown)
        ? text.length > 2500 ? "AI_LENGTH_LIMIT" : "AI_UNAVAILABLE"
        : usedMode === "ai" && mode === "fast" && !includeBreakdown ? "NMT_UNAVAILABLE" : null,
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
