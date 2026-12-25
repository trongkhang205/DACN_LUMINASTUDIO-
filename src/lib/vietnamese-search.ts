/**
 * Pure, client-safe Vietnamese accent/diacritic folding, search ranking,
 * deterministic pagination, and safe authentication callback URL resolution.
 * (Zero node:* or server-only imports so it can be shared across API routes, controllers, and UI.)
 */

export function foldVietnameseText(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .normalize("NFC")
    .toLowerCase()
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface SearchableStoryRecord {
  id: string;
  title: string;
  originalTitle?: string | null;
  author?: string | null;
  category?: string | null;
  genre?: string[] | null;
  tags?: string | string[] | null;
  status?: number | string | null;
  views?: number | null;
  rating?: number | null;
  isApproved?: boolean | null;
  createdAt?: string | Date | null;
}

export interface StorySearchOptions {
  query?: string | null;
  category?: string | null;
  status?: number | null;
  sort?: "newest" | "views" | "rating" | string | null;
  page?: number | null;
  pageSize?: number | null;
}

export interface PaginatedStorySearchResult<T> {
  items: T[];
  totalItems: number;
  totalPages: number;
  page: number;
  pageSize: number;
}

function extractCategories(item: SearchableStoryRecord): string[] {
  if (Array.isArray(item.genre) && item.genre.length > 0) {
    return item.genre.filter(Boolean);
  }
  if (typeof item.category === "string" && item.category.trim()) {
    return item.category
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
  }
  return [];
}

function extractTagsText(item: SearchableStoryRecord): string {
  if (Array.isArray(item.tags)) return item.tags.join(" ");
  if (typeof item.tags === "string") return item.tags;
  return "";
}

function resolveNumericStatus(status: number | string | null | undefined): number | null {
  if (typeof status === "number" && Number.isInteger(status)) return status;
  if (typeof status === "string") {
    const trimmed = status.trim();
    if (trimmed === "0" || trimmed === "1") return Number(trimmed);
    const folded = foldVietnameseText(trimmed);
    if (folded === "hoan thanh") return 1;
    if (folded === "dang cap nhat") return 0;
  }
  return null;
}

function resolveCreatedAtMs(val: string | Date | null | undefined): number {
  if (!val) return 0;
  if (val instanceof Date) return Number.isFinite(val.getTime()) ? val.getTime() : 0;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function scoreVietnameseStoryMatch(item: SearchableStoryRecord, rawQuery: string): number {
  const foldedQuery = foldVietnameseText(rawQuery);
  if (!foldedQuery) return 1;
  const tokens = foldedQuery.split(" ").filter(Boolean);
  if (tokens.length === 0) return 1;

  const rawTrimmedLower = rawQuery.normalize("NFC").trim().toLowerCase();
  const rawTitleLower = (item.title || "").normalize("NFC").trim().toLowerCase();

  const foldedTitle = foldVietnameseText(item.title);
  const foldedOrig = foldVietnameseText(item.originalTitle || "");
  const foldedAuthor = foldVietnameseText(item.author || "");
  const foldedCats = foldVietnameseText(extractCategories(item).join(" "));
  const foldedTags = foldVietnameseText(extractTagsText(item));
  const combined = `${foldedTitle} ${foldedOrig} ${foldedAuthor} ${foldedCats} ${foldedTags}`.trim();

  let score = 0;
  if (rawTitleLower === rawTrimmedLower) score += 1200;
  else if (foldedTitle === foldedQuery) score += 1000;
  else if (foldedTitle.startsWith(foldedQuery)) score += 650;
  else if (foldedTitle.includes(foldedQuery)) score += 450;

  if (foldedOrig && foldedOrig === foldedQuery) score += 800;
  else if (foldedOrig && foldedOrig.includes(foldedQuery)) score += 320;

  if (foldedAuthor && foldedAuthor.includes(foldedQuery)) score += 240;
  if (foldedCats && foldedCats.includes(foldedQuery)) score += 160;

  if (score === 0) {
    const allInTitle = tokens.every((tk) => foldedTitle.includes(tk));
    if (allInTitle) {
      score += 280;
    } else if (tokens.every((tk) => combined.includes(tk))) {
      score += 140;
    }
  }

  return score;
}

export function searchAndPaginateStories<T extends SearchableStoryRecord>(
  stories: readonly T[],
  options: StorySearchOptions = {}
): PaginatedStorySearchResult<T> {
  const rawQuery = (options.query || "").trim().slice(0, 100);
  const hasQuery = foldVietnameseText(rawQuery).length > 0;
  const rawCategory = (options.category || "").trim();
  const foldedCategory =
    rawCategory && rawCategory.toLowerCase() !== "all" ? foldVietnameseText(rawCategory) : "";
  const statusFilter =
    options.status === 0 || options.status === 1 ? options.status : null;
  const sortMode = options.sort || "newest";
  const page = Math.max(1, Math.min(1000, Math.floor(Number(options.page) || 1)));
  const pageSize = Math.max(1, Math.min(100, Math.floor(Number(options.pageSize) || 20)));

  const scored: Array<{ item: T; score: number }> = [];

  for (const item of stories) {
    // Public search strictly excludes unapproved / hidden stories
    if (item.isApproved === false) continue;

    if (statusFilter !== null) {
      if (resolveNumericStatus(item.status) !== statusFilter) continue;
    }

    if (foldedCategory) {
      const itemCats = extractCategories(item).map((c) => foldVietnameseText(c));
      const catMatched = itemCats.some(
        (c) => c === foldedCategory || c.includes(foldedCategory) || foldedCategory.includes(c)
      );
      if (!catMatched) continue;
    }

    const score = hasQuery ? scoreVietnameseStoryMatch(item, rawQuery) : 1;
    if (score <= 0) continue;
    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (hasQuery && b.score !== a.score) return b.score - a.score;

    if (sortMode === "views") {
      const dv = (b.item.views ?? 0) - (a.item.views ?? 0);
      if (dv !== 0) return dv;
    } else if (sortMode === "rating") {
      const dr = (b.item.rating ?? 0) - (a.item.rating ?? 0);
      if (dr !== 0) return dr;
      const dv = (b.item.views ?? 0) - (a.item.views ?? 0);
      if (dv !== 0) return dv;
    }

    const dt = resolveCreatedAtMs(b.item.createdAt) - resolveCreatedAtMs(a.item.createdAt);
    if (dt !== 0) return dt;

    const dvFallback = (b.item.views ?? 0) - (a.item.views ?? 0);
    if (dvFallback !== 0) return dvFallback;

    // Deterministic tie-breaker for duplicate titles (tựa trùng)
    return String(a.item.id).localeCompare(String(b.item.id));
  });

  const totalItems = scored.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const start = (page - 1) * pageSize;
  const items = scored.slice(start, start + pageSize).map((entry) => entry.item);

  return {
    items,
    totalItems,
    totalPages,
    page,
    pageSize,
  };
}

export function resolveSafeAuthCallbackUrl(
  rawCallbackUrl: string | null | undefined,
  currentOrigin?: string | null
): string {
  const raw = (rawCallbackUrl || "").trim();
  if (!raw) return "/";
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/login")) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    const allowedHosts = new Set(["localhost", "127.0.0.1", "luminatruyen.click"]);
    const host = parsed.hostname.toLowerCase();
    const sameOrigin = Boolean(currentOrigin && parsed.origin === currentOrigin);
    if (sameOrigin || allowedHosts.has(host)) {
      const rel = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      if (rel.startsWith("/") && !rel.startsWith("//") && !rel.startsWith("/login")) {
        return rel;
      }
    }
  } catch {
    // Malformed URL falls back safely to "/"
  }
  return "/";
}
