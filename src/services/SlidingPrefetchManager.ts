import { prisma } from "@/lib/prisma";
import { SmartFreeTranslator } from "@/lib/manga-translator/nmt-translator";
import { askGemini } from "@/lib/gemini";
import { preprocessBeforeTranslation, postprocessAfterTranslation } from "@/lib/text-preprocessor";
import {
  getCachedChapterTranslation,
  saveCachedChapterTranslation,
  normalizeTranslationLang,
} from "@/lib/chapter-translation-cache";
import { readChapterCacheIndexAsync } from "@/lib/manga-chapter-cache";
import { executeMangaScanBatch } from "@/lib/manga-scan-batch-core";

// ═══ [V22-SlidingPrefetch] Cửa sổ trượt dịch ngầm 3 chương kế tiếp (N+1, N+2, N+3) theo đúng ngôn ngữ người đọc ═══

export const ALLOWED_PREFETCH_LANGS = new Set([
  "vi",
  "en",
  "ja",
  "ko",
  "zh-CN",
  "zh-TW",
  "th",
  "fr",
  "de",
  "es",
  "ru",
]);

export function isValidPrefetchLang(lang: string): boolean {
  return ALLOWED_PREFETCH_LANGS.has(normalizeTranslationLang(lang));
}

export function selectNextChapterWindow<T extends { id: string }>(
  chapters: T[],
  currentChapterId: string,
  windowSize = 3
): T[] {
  if (!Array.isArray(chapters) || chapters.length === 0 || windowSize <= 0) return [];
  const idx = chapters.findIndex((c) => c.id === currentChapterId);
  if (idx === -1) return [];
  return chapters.slice(idx + 1, idx + 1 + windowSize);
}

interface ActiveWindowEntry {
  key: string;
  controller: AbortController;
  startedAt: number;
}

const g = globalThis as typeof globalThis & {
  __luminaSlidingPrefetchByUser?: Map<string, ActiveWindowEntry>;
  __luminaActiveBgMangaWindows?: number;
};

const userWindows = (g.__luminaSlidingPrefetchByUser ??= new Map<string, ActiveWindowEntry>());
const MAX_CONCURRENT_BG_MANGA = 1; // Chỉ 1 luồng nền Manga ưu tiên thấp để nhường GPU cho độc giả đang đọc trực tiếp!

function detectQuickLang(text: string): string {
  if (!text) return "auto";
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(text)) return "ja";
  if (/[\uac00-\ud7af]/.test(text)) return "ko";
  if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(text)) return "zh-CN";
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ]/i.test(text)) return "vi";
  if (/[\u0e00-\u0e7f]/.test(text)) return "th";
  if (/[\u0400-\u04ff]/.test(text)) return "ru";
  return "auto";
}

export class SlidingPrefetchManager {
  static async scheduleWindow(params: {
    requesterKey: string;
    storyId: string;
    currentChapterId: string;
    targetLang: string;
    windowSize?: number;
    allowMangaGpu?: boolean;
  }): Promise<{ scheduledIds: string[]; storyType: number; skippedReason?: string }> {
    const normLang = normalizeTranslationLang(params.targetLang);
    if (!ALLOWED_PREFETCH_LANGS.has(normLang)) {
      return { scheduledIds: [], storyType: 0, skippedReason: "unsupported_lang" };
    }

    const windowSize = Math.min(3, Math.max(1, params.windowSize ?? 3));
    const story = await prisma.story.findUnique({
      where: { id: params.storyId },
      select: { id: true, type: true, isApproved: true },
    });
    if (!story) {
      return { scheduledIds: [], storyType: 0, skippedReason: "story_not_found" };
    }

    if (story.type === 1 && !params.allowMangaGpu) {
      return { scheduledIds: [], storyType: 1, skippedReason: "auth_required_for_manga" };
    }

    const allChapters = await prisma.chapter.findMany({
      where: { storyId: story.id },
      orderBy: { chapterNumber: "asc" },
      select: { id: true, chapterNumber: true, title: true },
    });

    const nextChapters = selectNextChapterWindow(allChapters, params.currentChapterId, windowSize);
    if (nextChapters.length === 0) {
      return { scheduledIds: [], storyType: story.type, skippedReason: "no_next_chapters" };
    }

    const windowKey = `${story.id}:${params.currentChapterId}:${normLang}`;
    const prev = userWindows.get(params.requesterKey);
    if (prev && prev.key === windowKey && !prev.controller.signal.aborted) {
      // Đang chạy đúng cửa sổ này rồi -> không khởi chạy trùng
      return { scheduledIds: nextChapters.map((c) => c.id), storyType: story.type };
    }
    if (prev) {
      // Người đọc đổi chương hoặc đổi ngôn ngữ -> hủy ngay cửa sổ cũ!
      prev.controller.abort();
      userWindows.delete(params.requesterKey);
    }

    const controller = new AbortController();
    const entry: ActiveWindowEntry = { key: windowKey, controller, startedAt: Date.now() };
    userWindows.set(params.requesterKey, entry);

    if (story.type === 1) {
      void this.runMangaWindow(params.requesterKey, entry, story.id, nextChapters, normLang);
    } else {
      void this.runNovelWindow(params.requesterKey, entry, nextChapters, normLang);
    }

    return { scheduledIds: nextChapters.map((c) => c.id), storyType: story.type };
  }

  private static async runNovelWindow(
    requesterKey: string,
    entry: ActiveWindowEntry,
    chapters: Array<{ id: string; title: string; chapterNumber: number }>,
    targetLang: string
  ) {
    const { signal } = entry.controller;
    try {
      for (const meta of chapters) {
        if (signal.aborted) break;

        // 1) Bỏ qua ngay nếu đã có sẵn trong bảng ChapterTranslation!
        const cached = await getCachedChapterTranslation(meta.id, targetLang);
        if (cached) continue;

        const chap = await prisma.chapter.findUnique({
          where: { id: meta.id },
          select: { id: true, title: true, contentOriginal: true, contentTranslated: true },
        });
        if (!chap || signal.aborted) continue;

        // Nếu đích là Tiếng Việt và cột cũ contentTranslated đã có bản dịch hợp lệ -> đồng bộ sang ChapterTranslation 0ms
        const rawSrc = chap.contentOriginal || chap.contentTranslated || "";
        if (!rawSrc.trim()) continue;
        if (
          targetLang === "vi" &&
          chap.contentTranslated &&
          chap.contentTranslated.length > Math.max(100, rawSrc.length * 0.3)
        ) {
          await saveCachedChapterTranslation(chap.id, "vi", chap.title, chap.contentTranslated);
          continue;
        }

        const detected = detectQuickLang(rawSrc.slice(0, 1200));
        if (detected === targetLang && detected !== "auto") continue;

        const cleaned = preprocessBeforeTranslation(rawSrc, chap.title);
        if (cleaned.length < 20) continue;

        // Dịch tiêu đề
        let translatedTitle = chap.title || "";
        try {
          const [trT] = await SmartFreeTranslator.translateTexts([translatedTitle], detected, targetLang);
          if (trT && trT.trim()) translatedTitle = trT.trim();
        } catch {}

        if (signal.aborted) break;

        const paragraphs = cleaned
          .split(/\r?\n+/)
          .map((p) => p.trim())
          .filter(Boolean);
        const outParas: string[] = [];
        let succeeded = 0;

        for (let i = 0; i < paragraphs.length; i += 15) {
          if (signal.aborted) break;
          const batch = paragraphs.slice(i, i + 15);
          try {
            const tr = await SmartFreeTranslator.translateTexts(batch, detected, targetLang);
            outParas.push(...tr);
            succeeded++;
          } catch {
            if (signal.aborted) break;
            try {
              const aiOut = await askGemini(
                `Dịch đoạn tiểu thuyết sau sang '${targetLang}', giữ nguyên xuống dòng, chỉ trả về bản dịch thuần:\n\n${batch.join("\n\n")}`
              );
              if (aiOut && aiOut.trim()) {
                outParas.push(aiOut.trim());
                succeeded++;
              } else {
                outParas.push(...batch);
              }
            } catch {
              outParas.push(...batch);
            }
          }
          if (i + 15 < paragraphs.length && !signal.aborted) {
            await new Promise((r) => setTimeout(r, 80));
          }
        }

        if (!signal.aborted && succeeded > 0) {
          const finalText = postprocessAfterTranslation(outParas.join("\n\n"));
          if (finalText.length > cleaned.length * 0.2) {
            await saveCachedChapterTranslation(chap.id, targetLang, translatedTitle, finalText);
            if (targetLang === "vi") {
              await prisma.chapter
                .update({
                  where: { id: chap.id },
                  data: { contentTranslated: finalText, translatedAt: new Date() },
                })
                .catch(() => {});
            }
          }
        }
      }
    } catch (err: any) {
      if (!signal.aborted) {
        console.warn("[SlidingPrefetch/Novel] Warning:", err?.message);
      }
    } finally {
      if (userWindows.get(requesterKey) === entry) {
        userWindows.delete(requesterKey);
      }
    }
  }

  private static async runMangaWindow(
    requesterKey: string,
    entry: ActiveWindowEntry,
    storyId: string,
    chapters: Array<{ id: string; title: string; chapterNumber: number }>,
    targetLang: string
  ) {
    const { signal } = entry.controller;
    const activeCount = g.__luminaActiveBgMangaWindows ?? 0;
    if (activeCount >= MAX_CONCURRENT_BG_MANGA) {
      if (userWindows.get(requesterKey) === entry) userWindows.delete(requesterKey);
      return;
    }

    g.__luminaActiveBgMangaWindows = activeCount + 1;
    try {
      for (const meta of chapters) {
        if (signal.aborted) break;
        const images = await prisma.chapterImage.findMany({
          where: { chapterId: meta.id },
          orderBy: { order: "asc" },
          select: { url: true, order: true },
        });
        if (images.length === 0 || signal.aborted) continue;

        const existingIndex = await readChapterCacheIndexAsync(meta.id);
        const cachedMap = existingIndex[targetLang] || {};
        const pending: Array<{ pageIdx: number; imageUrl: string }> = [];
        for (let i = 0; i < images.length; i++) {
          if (!cachedMap[i] && images[i]?.url) {
            pending.push({ pageIdx: i, imageUrl: images[i].url });
          }
        }
        if (pending.length === 0) continue;

        // Ưu tiên thấp: 1 lô gọn 3 trang/lượt để nhường 4 slot GPU còn lại cho người đang đọc trực tiếp!
        let rollingContext = "";
        for (let i = 0; i < pending.length; i += 3) {
          if (signal.aborted) break;
          const slice = pending.slice(i, i + 3);
          try {
            const out = await executeMangaScanBatch({
              pages: slice,
              sourceLang: "auto",
              targetLang,
              storyId,
              chapterId: meta.id,
              qualityMode: "fast",
              forceRefresh: false,
              prevContext: rollingContext,
              signal,
            });
            for (const r of out.results) {
              if (Array.isArray(r.bubbles) && r.bubbles.length > 0) {
                const lines = r.bubbles
                  .map((b: any) => b.translatedText)
                  .filter(Boolean)
                  .slice(-2)
                  .join(" | ");
                if (lines) rollingContext = lines;
              }
            }
          } catch {
            if (signal.aborted) break;
          }
          if (i + 3 < pending.length && !signal.aborted) {
            await new Promise((r) => setTimeout(r, 250));
          }
        }
      }
    } catch (err: any) {
      if (!signal.aborted) {
        console.warn("[SlidingPrefetch/Manga] Warning:", err?.message);
      }
    } finally {
      g.__luminaActiveBgMangaWindows = Math.max(0, (g.__luminaActiveBgMangaWindows ?? 1) - 1);
      if (userWindows.get(requesterKey) === entry) {
        userWindows.delete(requesterKey);
      }
    }
  }
}
