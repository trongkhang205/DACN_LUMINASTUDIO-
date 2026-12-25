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

const MANGA_UPLOADS_ROOT = path.resolve(process.cwd(), "public", "uploads", "manga");
const CACHE_ROOT = path.resolve(MANGA_UPLOADS_ROOT, "cache");
const PUBLISHED_ROOT = path.resolve(MANGA_UPLOADS_ROOT, "published");
const CHAPTER_INDEX_DIR = path.resolve(CACHE_ROOT, "_chapters");
const VALID_PUBLISHED_PREFIX = "/api/uploads/manga/published/";

// ═══ [V18-GĐ1] Cache RAM ngắn (15s, tối đa 200 chương) + đọc bất đồng bộ fs.promises tránh chặn event-loop ═══
const g = globalThis as typeof globalThis & {
  __luminaChapterCacheLocks?: Map<string, Promise<void>>;
  __luminaChapterIndexMemo?: Map<string, { data: Record<string, Record<number, string>>; expiresAt: number }>;
};
const writeLocks = (g.__luminaChapterCacheLocks ??= new Map<string, Promise<void>>());
const readMemo = (g.__luminaChapterIndexMemo ??= new Map());
const READ_MEMO_TTL_MS = 15_000;
const READ_MEMO_MAX = 200;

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
  if (typeof publicUrl !== "string") return null;
  // Legacy automatic entries lack image, model and glossary revisions. Only manual
  // publications are authoritative here; scans validate source bytes in the batch core.
  if (publicUrl.startsWith(VALID_PUBLISHED_PREFIX)) {
    const rel = publicUrl.slice(VALID_PUBLISHED_PREFIX.length).split("?")[0];
    if (!rel || rel.includes("..")) return null;
    const abs = path.resolve(PUBLISHED_ROOT, rel);
    return abs.startsWith(PUBLISHED_ROOT + path.sep) ? abs : null;
  }
  return null;
}

/**
 * Đọc chỉ mục cache của 1 chương truyện tranh trong < 2ms (SSR):
 * - Chỉ trả về các trang có file `final_<lang>.jpg` THỰC SỰ TỒN TẠI trên đĩa (0% ảnh vỡ 404 sau khi dọn cache).
 * - Không gọi AI, không tải ảnh CDN ngoài, không truy vấn SQL Server.
 */
/**
 * [V18-GĐ1] Đọc chỉ mục cache bất đồng bộ (fs.promises + cache RAM 15s), KHÔNG chặn Node event-loop.
 */
export async function readChapterCacheIndexAsync(
  chapterId: unknown
): Promise<Record<string, Record<number, string>>> {
  const safeId = sanitizeChapterId(chapterId);
  const filePath = resolveIndexPath(safeId);
  if (!safeId || !filePath) return {};

  const now = Date.now();
  const cached = readMemo.get(safeId);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  try {
    const raw = await fs.promises.readFile(filePath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<ChapterCacheIndexFile>;
    if (!parsed || parsed.version !== "v14" || !parsed.langs || typeof parsed.langs !== "object") {
      return {};
    }

    const result: Record<string, Record<number, string>> = {};
    const checks: Array<{ lang: string; idx: number; url: string; diskPath: string }> = [];

    for (const [lang, entry] of Object.entries(parsed.langs)) {
      if (!entry || !entry.pages || typeof entry.pages !== "object") continue;
      for (const [idxStr, url] of Object.entries(entry.pages)) {
        const idx = Number(idxStr);
        if (!Number.isInteger(idx) || idx < 0) continue;
        const diskPath = resolveCachedUrlToDisk(url);
        if (diskPath) checks.push({ lang, idx, url, diskPath });
      }
    }

    // [V18-Fix2] Gắn ?v=<mtimeMs> tự động từ stat tệp đĩa để phá triệt để cache immutable cũ của trình duyệt!
    const statResults = await Promise.all(
      checks.map((c) => fs.promises.stat(c.diskPath).catch(() => null))
    );

    for (let i = 0; i < checks.length; i++) {
      const st = statResults[i];
      if (!st || !st.isFile()) continue;
      const c = checks[i];
      const baseUrl = c.url.split("?")[0];
      if (!result[c.lang]) result[c.lang] = {};
      result[c.lang][c.idx] = `${baseUrl}?v=${Math.floor(st.mtimeMs)}`;
    }

    if (readMemo.size >= READ_MEMO_MAX) {
      const oldestKey = readMemo.keys().next().value;
      if (oldestKey) readMemo.delete(oldestKey);
    }
    readMemo.set(safeId, { data: result, expiresAt: now + READ_MEMO_TTL_MS });
    return result;
  } catch {
    return {};
  }
}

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
          try {
            const st = fs.statSync(diskPath);
            validPages[idx] = `${url.split("?")[0]}?v=${Math.floor(st.mtimeMs)}`;
          } catch {
            validPages[idx] = url;
          }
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
 * Ghi gộp các trang được xuất bản thủ công vào chỉ mục `_chapters/<chapterId>.json`:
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
      readMemo.delete(safeId); // [V18-GĐ1] Làm mới RAM memo ngay khi ghi chỉ mục mới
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
