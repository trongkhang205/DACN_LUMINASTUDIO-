import { askGemini } from "@/lib/gemini";

export const STANDARD_GENRES = [
  "Hành Động",
  "Huyền Huyễn",
  "Tiên Hiệp",
  "Kiếm Hiệp",
  "Ngôn Tình",
  "Đô Thị",
  "Xuyên Không",
  "Học Đường",
  "Phiêu Lưu",
  "Hài Hước",
  "Trinh Thám",
  "Kinh Dị",
  "Khoa Huyễn",
  "Đời Thường",
  "Lịch Sử",
  "Giả Tưởng",
] as const;

export interface StoryAiEnrichment {
  category: string;
  tags: string;
  description: string;
  mainCharacter?: string;
  translatedTitle?: string; // [V18-Title] Tên Tiếng Việt chuẩn văn phong truyện
  originalTitle?: string;   // [V18-Title] Tên gốc đã lọc rác crawl (最新章节, - TruyenQQ...)
}

export function cleanScrapedStoryTitle(raw: string): string {
  return (raw || "")
    .replace(/\s*\[Tới (Chương|Chap)\s*\d+\]\s*-\s*(NetTruyen|TruyenQQ)/gi, "")
    .replace(/\s*-\s*(NetTruyen|TruyenQQ|BlogTruyen|TruyenFull|Piaotia|飘天文学)\s*$/gi, "")
    .replace(/(最新章节|全文阅读|无弹窗|在线阅读|免费阅读|完整版|目录)+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isLikelyVietnameseTitle(title: string): boolean {
  return /[ăđơưạảãằắặẳẵầấậẩẫẹẻẽềếệểễịỉĩọỏõồốộổỗờớợởỡụủũừứựửữỳỵỷỹ]/i.test(title || "");
}

function extractJson(raw: string): any | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s === -1 || e === -1 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return null;
  }
}

export async function enrichStoryWithAI(params: {
  title: string;
  author?: string;
  rawDescription?: string;
  sampleContent?: string;
  storyType: number; // 0 = novel, 1 = manga
}): Promise<StoryAiEnrichment | null> {
  const cleanOrigTitle = cleanScrapedStoryTitle(params.title || "");
  if (!cleanOrigTitle) return null;

  const snippet = (params.sampleContent || "").replace(/\s+/g, " ").trim().slice(0, 1400);
  const rawDesc = (params.rawDescription || "").replace(/\s+/g, " ").trim().slice(0, 800);
  const typeLabel = params.storyType === 1 ? "Truyện tranh (Manga/Manhwa/Manhua)" : "Tiểu thuyết (Light Novel/Web Novel)";

  const prompt = `Bạn là biên tập viên xuất bản của nền tảng Lumina Studio.
Hãy phân tích bộ ${typeLabel} sau để dịch tên truyện sang Tiếng Việt tự nhiên, phân loại thể loại chuẩn và viết tóm tắt thu hút người đọc:
- Tên truyện gốc: ${cleanOrigTitle}
- Tác giả: ${params.author || "Chưa rõ"}
- Mô tả gốc: ${rawDesc || "(trống)"}
- Trích đoạn mở đầu: ${snippet || "(chưa có)"}

Danh sách thể loại chuẩn ưu tiên: ${STANDARD_GENRES.join(", ")}.

Quy tắc dịch tên truyện (translatedTitle):
- Nếu tên gốc là tiếng Trung / Nhật / Hàn: dịch sang Tiếng Việt (Hán-Việt / văn phong truyện tự nhiên, gọn đẹp, KHÔNG kèm tên gốc trong ngoặc). Ví dụ: "恐龙大军在异界" -> "Đại Quân Khủng Long Ở Dị Giới", "妖神" -> "Yêu Thần".
- Nếu tên gốc là tiếng Anh: dịch tự nhiên sang Tiếng Việt; với thương hiệu nổi tiếng (One-Punch Man, One Piece, Boruto, Naruto...) hãy giữ tên thương hiệu và dịch phần phụ đề cho mượt.
- Nếu tên gốc ĐÃ là Tiếng Việt chuẩn: giữ nguyên tên đã làm sạch.

Trả về DUY NHẤT 1 đối tượng JSON hợp lệ (không markdown):
{
  "translatedTitle": "Tên truyện bằng Tiếng Việt gọn đẹp",
  "category": "Chọn đúng 1 thể loại chính phù hợp nhất từ danh sách trên",
  "tags": ["Thể loại phụ 1", "Thể loại phụ 2", "Từ khóa nổi bật 3"],
  "description": "Đoạn tóm tắt tiếng Việt mạch lạc, hấp dẫn khoảng 3-4 câu (70-130 từ), KHÔNG tiết lộ kết truyện, KHÔNG chứa link/quảng cáo web khác.",
  "mainCharacter": "Tên nhân vật chính nếu nhận diện được, nếu không để chuỗi rỗng"
}`;

  try {
    const raw = await askGemini(prompt);
    const parsed = extractJson(raw);
    if (!parsed || typeof parsed !== "object") return null;

    const rawCategory = typeof parsed.category === "string" ? parsed.category.trim() : "";
    const matchedGenre =
      STANDARD_GENRES.find((g) => g.toLowerCase() === rawCategory.toLowerCase()) ||
      rawCategory ||
      (params.storyType === 1 ? "Hành Động" : "Huyền Huyễn");

    const tagsArr = Array.isArray(parsed.tags)
      ? parsed.tags
          .filter((t: unknown) => typeof t === "string" && t.trim().length > 1)
          .map((t: string) => t.trim())
          .slice(0, 5)
      : [matchedGenre];

    const desc =
      typeof parsed.description === "string" && parsed.description.trim().length >= 30
        ? parsed.description.trim()
        : rawDesc || `Khám phá câu chuyện hấp dẫn "${cleanOrigTitle}" trên Lumina Studio.`;

    const mainCharacter =
      typeof parsed.mainCharacter === "string" && parsed.mainCharacter.trim()
        ? parsed.mainCharacter.trim().slice(0, 80)
        : undefined;

    const rawTranslatedTitle =
      typeof parsed.translatedTitle === "string" ? cleanScrapedStoryTitle(parsed.translatedTitle) : "";
    const translatedTitle =
      rawTranslatedTitle && rawTranslatedTitle.length >= 2 && rawTranslatedTitle.length <= 200
        ? rawTranslatedTitle
        : cleanOrigTitle;

    return {
      category: matchedGenre,
      tags: Array.from(new Set([matchedGenre, ...tagsArr])).join(", "),
      description: desc,
      mainCharacter,
      translatedTitle,
      originalTitle: cleanOrigTitle,
    };
  } catch (err) {
    console.warn("[story-ai-enricher] Gemini enrich skipped:", (err as Error)?.message);
    return null;
  }
}
