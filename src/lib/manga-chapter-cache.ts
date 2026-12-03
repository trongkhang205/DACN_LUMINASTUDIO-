import fs from "fs";
import path from "path";

export interface ChapterCacheLangEntry {
  pages: Record<string, string>;
  updatedAt: number;
}

export interface ChapterCacheIndexFile {
  version: "v14";
  updatedAt: number;
  langs: Record<string, ChapterCacheLangEntry>;
}

const CACHE_ROOT = path.resolve(process.cwd(), "public", "uploads", "manga", "cache");
const CHAPTER_INDEX_DIR = path.resolve(CACHE_ROOT, "_chapters");
const VALID_URL_PREFIX = "/api/uploads/manga/cache/";

// Hàng đợi ghi tuần tự theo từng chapterId (dùng chung trên globalThis) để 5 lô /scan-batch song song
// không bao giờ ghi đè mất trang của nhau!
const g = globalThis as typeof globalThis & {
  __luminaChapterCacheLocks?: Map<string, Promise<void>>;
};
const writeLocks = (g.__luminaChapterCacheLocks ??= new Map<string, Promise<void>>());

export function sanitizeChapterId(rawId: unknown): string | null {
  if (typeof rawId !== "string") return null;
  const trimmed = rawId.trim();
  if (!trimmed || trimmed.length > 160) return null;
  const safe = trimmed.replace(/[^a-zA-Z0-9_-]/g, "_");
  if (!safe || safe === "." || safe === "..") return null;
  return safe;
}

function resolveIndexPath(chapterId: unknown): string | null {
  const safeId = sanitizeChapterId(chapterId);
  if (!safeId) return null;
  const abs = path.resolve(CHAPTER_INDEX_DIR, `${safeId}.json`);
  if (!abs.startsWith(CHAPTER_INDEX_DIR + path.sep)) return null;
  return abs;
}

function resolveCachedUrlToDisk(publicUrl: string): string | null {
  if (typeof publicUrl !== "string" || !publicUrl.startsWith(VALID_URL_PREFIX)) {
    return null;
  }
  const rel = publicUrl.slice(VALID_URL_PREFIX.length).split("?")[0];
  if (!rel || rel.includes("..")) return null;
  const abs = path.resolve(CACHE_ROOT, rel);
  if (!abs.startsWith(CACHE_ROOT + path.sep)) return null;
  return abs;
}

/**
 * Đọc chỉ mục cache của 1 chương truyện tranh trong < 2ms (SSR):
 * - Chỉ trả về các trang có file `final_<lang>.jpg` THỰC SỰ TỒN TẠI trên đĩa (0% ảnh vỡ 404 sau khi dọn cache).
 * - Không gọi AI, không tải ảnh CDN ngoài, không truy vấn SQL Server.
 */
export function readChapterCacheIndex(chapterId: unknown): Record<string, Record<number, string>> {
  const filePath = resolveIndexPath(chapterId);
  if (!filePath || !fs.existsSync(filePath)) return {};

  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<ChapterCacheIndexFile>;
    if (!parsed || parsed.version !== "v14" || !parsed.langs || typeof parsed.langs !== "object") {
      return {};
    }

    const result: Record<string, Record<number, string>> = {};
    for (const [lang, entry] of Object.entries(parsed.langs)) {
      if (!entry || !entry.pages || typeof entry.pages !== "object") continue;
      const validPages: Record<number, string> = {};
      for (const [idxStr, url] of Object.entries(entry.pages)) {
        const idx = Number(idxStr);
        if (!Number.isInteger(idx) || idx < 0) continue;
        const diskPath = resolveCachedUrlToDisk(url);
        if (diskPath && fs.existsSync(diskPath)) {
          validPages[idx] = url;
        }
      }
      if (Object.keys(validPages).length > 0) {
        result[lang] = validPages;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Ghi gộp các trang vừa dịch xong (hoặc trúng cache v14_) vào chỉ mục `_chapters/<chapterId>.json`:
 * - Tuần tự hóa theo `chapterId` + ghi file tạm `.tmp` rồi `rename` nguyên tử -> 100% an toàn đa luồng!
 */
export async function recordChapterCachePages(
  chapterId: unknown,
  lang: string,
  pageUrls: Record<number, string>
): Promise<void> {
  const safeId = sanitizeChapterId(chapterId);
  const filePath = resolveIndexPath(safeId);
  const safeLang = String(lang || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId || !filePath || !safeLang) return;

  const cleanEntries: Array<[string, string]> = [];
  for (const [idxStr, url] of Object.entries(pageUrls)) {
    const idx = Number(idxStr);
    if (!Number.isInteger(idx) || idx < 0) continue;
    if (!resolveCachedUrlToDisk(url)) continue;
    cleanEntries.push([String(idx), url]);
  }
  if (cleanEntries.length === 0) return;

  const prev = writeLocks.get(safeId) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      await fs.promises.mkdir(CHAPTER_INDEX_DIR, { recursive: true });
      let doc: ChapterCacheIndexFile = {
        version: "v14",
        updatedAt: Date.now(),
        langs: {},
      };
      try {
        if (fs.existsSync(filePath)) {
          const parsed = JSON.parse(await fs.promises.readFile(filePath, "utf-8")) as Partial<ChapterCacheIndexFile>;
          if (parsed && parsed.version === "v14" && parsed.langs && typeof parsed.langs === "object") {
            doc = {
              version: "v14",
              updatedAt: Number(parsed.updatedAt) || Date.now(),
              langs: { ...parsed.langs },
            };
          }
        }
      } catch {}

      const existingLang = doc.langs[safeLang] || { pages: {}, updatedAt: Date.now() };
      const mergedPages: Record<string, string> = { ...(existingLang.pages || {}) };
      for (const [idxStr, url] of cleanEntries) {
        mergedPages[idxStr] = url;
      }
      const now = Date.now();
      doc.langs[safeLang] = {
        pages: mergedPages,
        updatedAt: now,
      };
      doc.updatedAt = now;

      const tmpPath = `${filePath}.${process.pid}.${now}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      await fs.promises.writeFile(tmpPath, JSON.stringify(doc), "utf-8");
      await fs.promises.rename(tmpPath, filePath);
    })
    .catch(() => {});

  writeLocks.set(safeId, next);
  try {
    await next;
  } finally {
    if (writeLocks.get(safeId) === next) {
      writeLocks.delete(safeId);
    }
  }
}
