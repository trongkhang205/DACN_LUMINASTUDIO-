/**
 * Lumina Studio — Disk Cache Auto-Cleanup (V16 Prefix + LRU + Max Age)
 * - Bảo vệ thư mục chỉ mục `_chapters` & dọn tự động URL chết trong `_chapters/*.json`.
 * - Xóa các thư mục cache Manga thế hệ cũ (không bắt đầu bằng `v16_`).
 * - Dọn ảnh upload tạm ở `public/uploads/translate` (> 24 giờ).
 * - Giữ tổng dung lượng cache Audio & Manga dưới 2 GB / 14 ngày.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const AUDIO_CACHE_DIR = path.join(ROOT, 'public', 'audio', 'cache');
const MANGA_CACHE_DIR = path.join(ROOT, 'public', 'uploads', 'manga', 'cache');
const TRANSLATE_UPLOAD_DIR = path.join(ROOT, 'public', 'uploads', 'translate');
const VITEST_TMP_DIR = path.join(ROOT, 'vitest_tmp');

const ACTIVE_MANGA_PREFIX = 'v16_';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const TRANSLATE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

function dirSizeAndMtime(dirPath) {
  let size = 0;
  let newest = 0;
  try {
    const st = fs.statSync(dirPath);
    newest = st.mtimeMs;
    for (const name of fs.readdirSync(dirPath)) {
      const full = path.join(dirPath, name);
      try {
        const s = fs.statSync(full);
        if (s.isDirectory()) {
          const sub = dirSizeAndMtime(full);
          size += sub.size;
          if (sub.mtimeMs > newest) newest = sub.mtimeMs;
        } else {
          size += s.size;
          if (s.mtimeMs > newest) newest = s.mtimeMs;
        }
      } catch {}
    }
  } catch {}
  return { size, mtimeMs: newest };
}

function removeEntry(fullPath, isDir) {
  try {
    if (isDir) fs.rmSync(fullPath, { recursive: true, force: true });
    else fs.unlinkSync(fullPath);
    return true;
  } catch {
    return false;
  }
}

const now = Date.now();
let removed = 0;
let freedBytes = 0;

// 1. Dọn ảnh upload tạm ở /translate (> 24h)
if (fs.existsSync(TRANSLATE_UPLOAD_DIR)) {
  for (const name of fs.readdirSync(TRANSLATE_UPLOAD_DIR)) {
    if (name === '.gitkeep') continue;
    const full = path.join(TRANSLATE_UPLOAD_DIR, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile() && now - st.mtimeMs > TRANSLATE_MAX_AGE_MS) {
        if (removeEntry(full, false)) {
          removed++;
          freedBytes += st.size;
        }
      }
    } catch {}
  }
}

// 1b. Dọn thư mục tạm `vitest_tmp` (sinh ra bởi unit test)
if (fs.existsSync(VITEST_TMP_DIR)) {
  try {
    const info = dirSizeAndMtime(VITEST_TMP_DIR);
    if (removeEntry(VITEST_TMP_DIR, true)) {
      removed++;
      freedBytes += info.size;
    }
  } catch {}
}

// 2. Xóa các thư mục cache Manga phiên bản cũ (legacy / v11_ / v14_), luôn bảo vệ `_chapters`
const activeEntries = [];
if (fs.existsSync(MANGA_CACHE_DIR)) {
  for (const name of fs.readdirSync(MANGA_CACHE_DIR)) {
    if (name === '_chapters') continue;
    const full = path.join(MANGA_CACHE_DIR, name);
    try {
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        const info = dirSizeAndMtime(full);
        if (!name.startsWith(ACTIVE_MANGA_PREFIX)) {
          if (removeEntry(full, true)) {
            removed++;
            freedBytes += info.size;
          }
          continue;
        }
        activeEntries.push({ path: full, isDir: true, size: info.size, mtimeMs: info.mtimeMs });
      } else {
        activeEntries.push({ path: full, isDir: false, size: st.size, mtimeMs: st.mtimeMs });
      }
    } catch {}
  }
}

// 3. Thu thập cache Audio
if (fs.existsSync(AUDIO_CACHE_DIR)) {
  for (const name of fs.readdirSync(AUDIO_CACHE_DIR)) {
    const full = path.join(AUDIO_CACHE_DIR, name);
    try {
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        const info = dirSizeAndMtime(full);
        activeEntries.push({ path: full, isDir: true, size: info.size, mtimeMs: info.mtimeMs });
      } else {
        activeEntries.push({ path: full, isDir: false, size: st.size, mtimeMs: st.mtimeMs });
      }
    } catch {}
  }
}

// 4. Hết hạn > 14 ngày
const remaining = [];
for (const e of activeEntries) {
  if (now - e.mtimeMs > MAX_AGE_MS) {
    if (removeEntry(e.path, e.isDir)) {
      removed++;
      freedBytes += e.size;
    }
  } else {
    remaining.push(e);
  }
}

// 5. Giới hạn tổng dung lượng 2 GB (LRU: xóa cũ nhất trước)
remaining.sort((a, b) => a.mtimeMs - b.mtimeMs);
let totalBytes = remaining.reduce((acc, e) => acc + e.size, 0);
while (totalBytes > MAX_TOTAL_BYTES && remaining.length > 0) {
  const oldest = remaining.shift();
  if (removeEntry(oldest.path, oldest.isDir)) {
    removed++;
    freedBytes += oldest.size;
    totalBytes -= oldest.size;
  }
}

// 6. Đồng bộ dọn URL chết trong `_chapters/*.json` (trỏ tới file cache đã bị xóa)
let prunedChapterRefs = 0;
const chaptersIdxDir = path.join(MANGA_CACHE_DIR, '_chapters');
if (fs.existsSync(chaptersIdxDir)) {
  for (const fname of fs.readdirSync(chaptersIdxDir)) {
    if (!fname.endsWith('.json')) continue;
    const idxFile = path.join(chaptersIdxDir, fname);
    try {
      const raw = JSON.parse(fs.readFileSync(idxFile, 'utf8'));
      const langs = raw?.langs;
      if (!langs || typeof langs !== 'object') continue;
      let changed = false;
      for (const lang of Object.keys(langs)) {
        const langEntry = langs[lang];
        const pageMap =
          langEntry && typeof langEntry.pages === 'object' ? langEntry.pages : langEntry;
        if (!pageMap || typeof pageMap !== 'object') continue;
        for (const pageIdx of Object.keys(pageMap)) {
          const url = String(pageMap[pageIdx] || '');
          const cleanUrl = url.split('?')[0];
          const normalizedRel = cleanUrl.startsWith('/api/uploads/')
            ? cleanUrl.slice('/api'.length)
            : cleanUrl;
          if (normalizedRel.startsWith('/uploads/')) {
            const diskPath = path.join(ROOT, 'public', normalizedRel.replace(/^\/+/, ''));
            if (!fs.existsSync(diskPath)) {
              delete pageMap[pageIdx];
              prunedChapterRefs++;
              changed = true;
            }
          }
        }
        if (Object.keys(pageMap).length === 0) {
          delete langs[lang];
          changed = true;
        }
      }
      if (changed) {
        if (Object.keys(langs).length === 0) {
          fs.unlinkSync(idxFile);
        } else {
          raw.updatedAt = Date.now();
          fs.writeFileSync(idxFile, JSON.stringify(raw), 'utf8');
        }
      }
    } catch {}
  }
}

console.log(
  `[CacheCleanup] Done. Removed=${removed}, PrunedIndexRefs=${prunedChapterRefs}, Freed=${(freedBytes / 1024 / 1024).toFixed(2)} MB, Remaining=${(totalBytes / 1024 / 1024).toFixed(2)} MB`
);
