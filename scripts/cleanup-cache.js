/**
 * Lumina Studio — Disk Cache Auto-Cleanup (LRU + Max Age)
 * Giữ dung lượng thư mục cache Audio & Manga dưới ngưỡng an toàn (mặc định 2GB / 14 ngày).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CACHE_DIRS = [
  path.join(ROOT, 'public', 'audio', 'cache'),
  path.join(ROOT, 'public', 'uploads', 'manga', 'cache'),
];
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

function collectEntries(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        // Compute total size of cache folder (e.g. manga/<sha256>/)
        let size = 0;
        let newest = stat.mtimeMs;
        for (const sub of fs.readdirSync(full)) {
          const s = fs.statSync(path.join(full, sub));
          size += s.size;
          if (s.mtimeMs > newest) newest = s.mtimeMs;
        }
        results.push({ path: full, isDir: true, size, mtimeMs: newest });
      } else {
        results.push({ path: full, isDir: false, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    } catch {}
  }
  return results;
}

function removeEntry(entry) {
  try {
    if (entry.isDir) fs.rmSync(entry.path, { recursive: true, force: true });
    else fs.unlinkSync(entry.path);
    return true;
  } catch {
    return false;
  }
}

const now = Date.now();
let entries = CACHE_DIRS.flatMap(collectEntries);
let removed = 0;
let freedBytes = 0;

// 1. Remove expired entries (> 14 days)
const remaining = [];
for (const e of entries) {
  if (now - e.mtimeMs > MAX_AGE_MS) {
    if (removeEntry(e)) {
      removed++;
      freedBytes += e.size;
    }
  } else {
    remaining.push(e);
  }
}

// 2. Enforce 2GB total cap (LRU: oldest first)
remaining.sort((a, b) => a.mtimeMs - b.mtimeMs);
let totalBytes = remaining.reduce((acc, e) => acc + e.size, 0);
while (totalBytes > MAX_TOTAL_BYTES && remaining.length > 0) {
  const oldest = remaining.shift();
  if (removeEntry(oldest)) {
    removed++;
    freedBytes += oldest.size;
    totalBytes -= oldest.size;
  }
}

console.log(
  `[CacheCleanup] Done. Removed=${removed}, Freed=${(freedBytes / 1024 / 1024).toFixed(2)} MB, Remaining=${(totalBytes / 1024 / 1024).toFixed(2)} MB`
);
