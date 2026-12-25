import {
  splitEmotionAwareChunks,
  type EmotionMode,
} from "@/lib/audio-emotion";
import {
  tokenizeForKaraoke,
  normalizeKaraokeToken,
} from "@/lib/karaoke-tokenizer";

// ═══ [V19-Modular] Pure Karaoke Lockstep Matcher & Time Resolver (tách từ AudioPlayer để unit-test 100%) ═══

export interface ChunkWordRange {
  chunkIndex: number;
  startWord: number;
  endWord: number;
  wordCount: number;
}

export interface WordTimingMeta {
  viewIdx: number;
  offset: number;
  chunkIndex?: number;
  text?: string;
}

/**
 * Neo chuỗi 4 -> 3 -> 2 từ liên tiếp để xác định chính xác vị trí đầu mỗi chunk
 * trong danh sách từ đã chuẩn hóa trên giao diện (0 từ lệch, chống nhảy cóc).
 */
export function findChunkStartInViewWords(
  chunkText: string,
  normalizedViewWords: string[],
  lang: string,
  hintIdx: number
): number {
  const total = normalizedViewWords.length;
  if (total === 0) return 0;
  const chunkNorm = tokenizeForKaraoke(chunkText, lang)
    .map((w) => normalizeKaraokeToken(w))
    .filter(Boolean);
  if (chunkNorm.length === 0) return Math.max(0, Math.min(total - 1, hintIdx));

  const lo = Math.max(0, hintIdx - 18);
  const hi = Math.min(total - 1, hintIdx + 48);
  const sigLen = Math.min(4, chunkNorm.length);

  for (let need = sigLen; need >= 2; need--) {
    let bestPos = -1;
    let bestDist = Infinity;
    for (let i = lo; i <= hi - need + 1; i++) {
      let ok = true;
      for (let k = 0; k < need; k++) {
        if (normalizedViewWords[i + k] !== chunkNorm[k]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const dist = Math.abs(i - hintIdx);
        if (dist < bestDist) {
          bestDist = dist;
          bestPos = i;
        }
      }
    }
    if (bestPos !== -1) return bestPos;
  }

  // Fallback khớp 1 từ chính xác trong bán kính chặt ±8 từ
  const firstTok = chunkNorm[0];
  const sLo = Math.max(0, hintIdx - 8);
  const sHi = Math.min(total - 1, hintIdx + 8);
  for (let i = sLo; i <= sHi; i++) {
    if (normalizedViewWords[i] === firstTok) return i;
  }
  return Math.max(0, Math.min(total - 1, hintIdx));
}

/**
 * Chia chương thành các đoạn cảm xúc khớp 1-1 với backend và ánh xạ ranh giới từ liền kề
 * (không hở, không chồng chéo giữa chunk i và chunk i+1).
 */
export function computeChunkWordRanges(
  text: string,
  lang: string,
  emoMode: EmotionMode,
  multiVoice = false
): ChunkWordRange[] {
  const planned = splitEmotionAwareChunks(text, 1.0, emoMode, multiVoice);
  const viewWords = tokenizeForKaraoke(text, lang);
  const normalizedViewWords = viewWords.map((w) => normalizeKaraokeToken(w));
  const totalWords = viewWords.length;

  let cursor = 0;
  const ranges: ChunkWordRange[] = planned.map((ch, idx) => {
    const wc = Math.max(1, tokenizeForKaraoke(ch.text, lang).length);
    const anchoredStart =
      idx === 0 ? 0 : findChunkStartInViewWords(ch.text, normalizedViewWords, lang, cursor);
    const startWord = idx === 0 ? 0 : Math.max(cursor > 0 ? cursor - 6 : 0, anchoredStart);
    cursor = Math.min(totalWords, startWord + wc);
    return { chunkIndex: idx, startWord, endWord: cursor, wordCount: wc };
  });

  for (let i = 0; i < ranges.length - 1; i++) {
    const nextStart = ranges[i + 1].startWord;
    if (nextStart > ranges[i].startWord) {
      ranges[i].endWord = nextStart;
      ranges[i].wordCount = Math.max(1, nextStart - ranges[i].startWord);
    }
  }
  if (ranges.length > 0 && totalWords > 0) {
    const last = ranges[ranges.length - 1];
    last.endWord = totalWords;
    last.wordCount = Math.max(1, totalWords - last.startWord);
  }
  return ranges;
}

/**
 * Nội suy thời điểm cục bộ (giây) trong file audio của chunk ứng với từ `viewIdx` khi người dùng bấm tua.
 */
export function resolveLocalTimeFromMeta(
  chunkMeta: WordTimingMeta[],
  baseOffsetMs: number,
  durationMs: number,
  viewIdx: number,
  fallbackRatio: number
): number {
  const safeDurSec = Math.max(0.5, (durationMs || 4000) / 1000);
  if (Array.isArray(chunkMeta) && chunkMeta.length > 0) {
    const exact = chunkMeta.find((m) => m.viewIdx === viewIdx);
    if (exact && typeof exact.offset === "number") {
      return Math.max(0, (exact.offset - baseOffsetMs) / 1000);
    }
    let prev: WordTimingMeta | null = null;
    let next: WordTimingMeta | null = null;
    for (let i = 0; i < chunkMeta.length; i++) {
      const m = chunkMeta[i];
      if (typeof m.viewIdx !== "number") continue;
      if (m.viewIdx < viewIdx) {
        prev = m;
      } else if (m.viewIdx > viewIdx) {
        next = m;
        break;
      }
    }
    if (prev && next && next.viewIdx > prev.viewIdx) {
      const frac = (viewIdx - prev.viewIdx) / (next.viewIdx - prev.viewIdx);
      const interpMs = prev.offset + frac * Math.max(0, next.offset - prev.offset);
      return Math.max(0, (interpMs - baseOffsetMs) / 1000);
    }
    if (prev && !next) {
      const prevSec = Math.max(0, (prev.offset - baseOffsetMs) / 1000);
      const stepSec = Math.min(
        0.45,
        Math.max(0.12, (safeDurSec - prevSec) / Math.max(2, viewIdx - prev.viewIdx + 1))
      );
      return Math.min(Math.max(0, safeDurSec - 0.15), prevSec + (viewIdx - prev.viewIdx) * stepSec);
    }
    if (next && !prev) {
      return Math.max(0, ((next.offset - baseOffsetMs) / 1000) * 0.5);
    }
  }
  return Math.max(0, Math.min(safeDurSec - 0.15, fallbackRatio * safeDurSec));
}

/**
 * Tìm từ đang đọc tại thời điểm `currentGlobalMs` trong danh sách metadata đã sắp xếp tăng dần.
 */
export function findActiveWordAtTime(
  chunkMeta: WordTimingMeta[],
  currentGlobalMs: number
): WordTimingMeta | null {
  if (!Array.isArray(chunkMeta) || chunkMeta.length === 0) return null;
  let lo = 0;
  let hi = chunkMeta.length - 1;
  let best = chunkMeta[0];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (chunkMeta[mid].offset <= currentGlobalMs) {
      best = chunkMeta[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}
