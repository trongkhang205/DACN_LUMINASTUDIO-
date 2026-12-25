export type ProjectScaleKind = "oneshot" | "series" | "novel" | "character_pack";

export function formatChapterLabel(
  chapterNumber: number,
  chapterKind?: string | null
): string {
  const numStr = Number.isInteger(chapterNumber)
    ? String(chapterNumber)
    : String(Number(chapterNumber.toFixed(2)));
  if (chapterKind === "PROLOGUE" || chapterNumber === 0) {
    return `Chap ${numStr} • Mở đầu`;
  }
  if (chapterKind === "EXTRA") {
    return `Chap ${numStr} • Ngoại truyện`;
  }
  if (chapterKind === "SPECIAL") {
    return `Chap ${numStr} • Đặc biệt`;
  }
  return `Chap ${numStr}`;
}

export function classifyProjectScale(project: {
  _count?: Partial<Record<'comicChapters'|'pages'|'novelChapters'|'characters',number>>;
  workType?: string | null;
  comicChapters?: Array<{ id: string }>;
  pages?: Array<{ id: string }>;
  novelChapters?: Array<{ id: string }>;
  characters?: Array<{ id: string }>;
}): { kind: ProjectScaleKind; badge: string; detail: string } {
  const wt = project.workType || "COMIC_ORIGINAL";
  const comicChapCount = project._count?.comicChapters ?? project.comicChapters?.length ?? 0;
  const pageCount = project._count?.pages ?? project.pages?.length ?? 0;
  const novelChapCount = project._count?.novelChapters ?? project.novelChapters?.length ?? 0;
  const charCount = project._count?.characters ?? project.characters?.length ?? 0;

  if (wt === "NOVEL_ORIGINAL" || (novelChapCount > 0 && pageCount === 0)) {
    return {
      kind: "novel",
      badge: "Tiểu thuyết",
      detail: `${novelChapCount} chương chữ`,
    };
  }
  if (wt === "CHARACTER_PACK" || (charCount > 0 && pageCount === 0 && novelChapCount === 0)) {
    return {
      kind: "character_pack",
      badge: "Gói Nhân Vật",
      detail: `${charCount} nhân vật khóa`,
    };
  }
  if (comicChapCount >= 2 || pageCount > 6) {
    return {
      kind: "series",
      badge: "Series nhiều Chap",
      detail: `${Math.max(1, comicChapCount)} chap • ${pageCount} trang`,
    };
  }
  return {
    kind: "oneshot",
    badge: "One-shot",
    detail: `${Math.max(1, comicChapCount)} chap • ${pageCount} trang`,
  };
}

export function isComicWorkType(workType?: string | null): boolean {
  return workType === "COMIC_ORIGINAL" || workType === "COMIC_ADAPTATION" || !workType;
}

/**
 * [V37-T5.1] Quy tắc gộp 2 bộ truyện cùng loại (Type-Safe Project Merge):
 * - COMIC_ORIGINAL / COMIC_ADAPTATION ↔ COMIC_ORIGINAL / COMIC_ADAPTATION: HỢP LỆ
 * - NOVEL_ORIGINAL ↔ NOVEL_ORIGINAL: HỢP LỆ
 * - CHARACTER_PACK → COMIC_*: HỢP LỆ (nạp dàn nhân vật vào bộ truyện tranh đích)
 * - COMIC ↔ NOVEL: CẤM TUYỆT ĐỐI (tránh hỏng cấu trúc dữ liệu ảnh/chữ)
 */
export function validateProjectMergeCompatibility(
  sourceWorkType?: string | null,
  targetWorkType?: string | null
): { allowed: boolean; mode: "comic_to_comic" | "novel_to_novel" | "pack_to_comic" | "blocked"; reason?: string } {
  const src = sourceWorkType || "COMIC_ORIGINAL";
  const tgt = targetWorkType || "COMIC_ORIGINAL";

  if (isComicWorkType(src) && isComicWorkType(tgt)) {
    return { allowed: true, mode: "comic_to_comic" };
  }
  if (src === "NOVEL_ORIGINAL" && tgt === "NOVEL_ORIGINAL") {
    return { allowed: true, mode: "novel_to_novel" };
  }
  if (src === "CHARACTER_PACK" && isComicWorkType(tgt)) {
    return { allowed: true, mode: "pack_to_comic" };
  }
  return {
    allowed: false,
    mode: "blocked",
    reason: `Không thể gộp trực tiếp "${src}" vào "${tgt}". Chỉ cho phép gộp cùng loại (Truyện Tranh ↔ Truyện Tranh, Tiểu thuyết ↔ Tiểu thuyết, hoặc Gói Nhân Vật → Truyện Tranh).`,
  };
}

/**
 * Chia thông minh một đoạn truyện dài theo điểm ngắt cảnh/đoạn văn để tạo kế hoạch chia trang/chap mượt mà.
 */
export function smartSplitTextIntoSegments(rawText: string, maxCharsPerSegment = 1800): string[] {
  const clean = (rawText || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  if (clean.length <= maxCharsPerSegment) return [clean];

  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const segments: string[] = [];
  let current = "";

  for (const para of paragraphs) {
    if (!current) {
      current = para;
      continue;
    }
    if (current.length + 2 + para.length <= maxCharsPerSegment) {
      current = `${current}\n\n${para}`;
    } else {
      segments.push(current);
      current = para;
    }
  }
  if (current) segments.push(current);
  return segments;
}

export const CHAPTER_FORMAT_PRESETS = {
  cinematic: { label: "Cinematic", min: 1, max: 40, pages: 15, panels: 1, scenes: 4, mode: "manga_page" },
  quick_demo: { label: "Demo nhanh", min: 1, max: 5, pages: 4, panels: 4, scenes: 4, mode: "manga_page" },
  webtoon_standard: { label: "Webtoon", min: 15, max: 25, pages: 18, panels: 2, scenes: 4, mode: "webtoon_scroll" },
  manga_weekly: { label: "Manga tuần", min: 15, max: 20, pages: 18, panels: 5, scenes: 5, mode: "manga_page" },
  comic_us: { label: "Comic Mỹ", min: 20, max: 24, pages: 22, panels: 5, scenes: 6, mode: "manga_page" },
  manga_monthly_batched: { label: "Manga tháng · 4 đợt", min: 36, max: 40, pages: 40, panels: 5, scenes: 6, mode: "manga_page" },
} as const;
export type ChapterFormatPreset = keyof typeof CHAPTER_FORMAT_PRESETS;
