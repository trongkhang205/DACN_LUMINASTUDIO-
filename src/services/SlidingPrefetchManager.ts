import { prisma } from "@/lib/prisma";
import { freemem } from "node:os";
import { isGpuFocusActive } from "@/lib/studio/gpu-focus";
import { readingWindow } from "@/lib/studio/production-timing";
import { SmartFreeTranslator } from "@/lib/manga-translator/nmt-translator";
import { preprocessBeforeTranslation, postprocessAfterTranslation } from "@/lib/text-preprocessor";
import { detectLanguageQuick } from "@/lib/translate-utils";
import {
  getCachedChapterTranslation, getChapterText,
  saveCachedChapterTranslation,
  normalizeTranslationLang,
} from "@/lib/chapter-translation-cache";
import { checkTranslation } from "@/lib/translation-quality";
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

type PrefetchRequest = {
  requesterKey: string;
  requestId?: string;
  storyId: string;
  currentChapterId: string;
  targetLang: string;
  windowSize?: number;
  allowMangaGpu?: boolean;
  isAdmin?: boolean;
};

interface SharedWindow {
  controller: AbortController;
  readers: Set<string>;
}
interface Subscription {
  requestId?: string;
  selection: string;
  work?: SharedWindow;
}

const g = globalThis as typeof globalThis & {
  __luminaPrefetch?: {
    subscriptions: Map<string, Subscription>;
    windows: Map<string, SharedWindow>;
    lanes: Map<number, Promise<void>>;
    cancelled: Map<string, number>;
  };
};
const {subscriptions, windows, lanes, cancelled} = (g.__luminaPrefetch ??= {
  subscriptions: new Map<string, Subscription>(),
  windows: new Map<string, SharedWindow>(),
  lanes: new Map<number, Promise<void>>(),
  cancelled: new Map<string, number>(),
});

function release(reader: string, work?: SharedWindow) {
  if (work && work.readers.delete(reader) && !work.readers.size) work.controller.abort();
}

function detach(reader: string) {
  release(reader,subscriptions.get(reader)?.work);
  subscriptions.delete(reader);
}

function detectQuickLang(text: string): string {
  if (!text) return "auto";
  const detected = detectLanguageQuick(text);
  return detected === "en" ? "auto" : detected;
}

export class SlidingPrefetchManager {
  static cancelWindow(reader: string, requestId: string) {
    // Browser cleanup may reach the server before its original POST.
    const now = Date.now();
    for (const [key, until] of cancelled) {
      if (until > now && cancelled.size < 2048) break;
      cancelled.delete(key);
    }
    cancelled.set(JSON.stringify([reader, requestId]), now + 60_000);
    if (subscriptions.get(reader)?.requestId === requestId) detach(reader);
  }

  static async scheduleWindow(params: PrefetchRequest): Promise<{
    scheduledIds: string[]; storyType: number; skippedReason?: string;
  }> {
    const {requesterKey: reader, requestId} = params;
    const skip = (skippedReason:string, storyType=0) => ({scheduledIds:[],storyType,skippedReason});
    if (requestId && (cancelled.get(JSON.stringify([reader, requestId])) ?? 0) > Date.now()) {
      return skip("cancelled");
    }
    // Reserve the slot before the first await: an older SQL lookup may finish last.
    const selection = JSON.stringify([params.storyId,params.currentChapterId,params.targetLang,params.windowSize]);
    const previousSubscription = subscriptions.get(reader);
    if (previousSubscription?.selection !== selection) detach(reader);
    const subscription: Subscription = {requestId,selection,work:subscriptions.get(reader)?.work};
    subscriptions.set(reader, subscription);
    let scheduled = false;
    try {
      const normLang = normalizeTranslationLang(params.targetLang);
      if (!ALLOWED_PREFETCH_LANGS.has(normLang)) return skip("unsupported_lang");
      if (/^(1|true)$/i.test(process.env.AI_LOCAL_ONLY ?? "")) return skip("local_only");
      const story = await prisma.story.findUnique({
        where: { id: params.storyId },
        select: { id: true, type: true, isApproved: true },
      });
      if (subscriptions.get(reader) !== subscription) return skip("superseded");
      if (!story) return skip("story_not_found");
      if (!story.isApproved && !params.isAdmin) return skip("story_not_approved", story.type);
      if (story.type === 1 && !params.allowMangaGpu) return skip("auth_required_for_manga", 1);

      const limit = readingWindow(3, freemem() / 1048576, story.type === 1 && isGpuFocusActive());
      if (!limit) return skip("resource_pressure", story.type);
      const size = Math.min(limit, Math.max(1, Math.floor(params.windowSize ?? 3)));
      const allChapters = await prisma.chapter.findMany({
        where: { storyId: story.id },
        cursor: { id: params.currentChapterId },
        take: size + 1,
        orderBy: { chapterNumber: "asc" },
        select: { id: true, chapterNumber: true, title: true },
      });
      if (subscriptions.get(reader) !== subscription) return skip("superseded", story.type);
      const chapters = selectNextChapterWindow(allChapters, params.currentChapterId, size);
      if (!chapters.length) return skip("no_next_chapters", story.type);
      const scheduledIds = chapters.map(c => c.id);
      const key = JSON.stringify([story.type,story.id,normLang,scheduledIds]);
      const existing = windows.get(key);
      if (subscription.work !== existing) release(reader,subscription.work);
      if (existing && !existing.controller.signal.aborted) {
        subscription.work = existing;
        existing.readers.add(reader);
      } else {
        const work = {controller:new AbortController(),readers:new Set([reader])};
        subscription.work = work;
        windows.set(key,work);
        // A replacement starts only once the old I/O has drained. One lane per media type.
        const lane = story.type === 1 ? 1 : 0;
        const previous = lanes.get(lane) ?? Promise.resolve();
        const task = previous.then(async () => {
          const {signal} = work.controller;
          if (signal.aborted) return;
          if (lane === 1) await this.runMangaWindow(signal,story.id,chapters,normLang);
          else await this.runNovelWindow(signal,chapters,normLang);
        }).finally(() => {
          if (lanes.get(lane) === task) lanes.delete(lane);
          if (windows.get(key) === work) windows.delete(key);
          for (const client of work.readers) {
            if (subscriptions.get(client)?.work === work) subscriptions.delete(client);
          }
        });
        lanes.set(lane,task);
      }
      scheduled = true;
      return {scheduledIds,storyType:story.type};
    } finally {
      if (!scheduled && subscriptions.get(reader) === subscription) detach(reader);
    }
  }

  private static async runNovelWindow(
    signal: AbortSignal,
    chapters: Array<{ id: string; title: string; chapterNumber: number }>,
    targetLang: string
  ) {
    try {
      for (const meta of chapters) {
        if (signal.aborted) break;

        const chap = await getChapterText(meta.id);
        if (!chap || signal.aborted || (targetLang === "vi" && chap.authored)) continue;
        if (await getCachedChapterTranslation(chap,targetLang) || signal.aborted) continue;
        const rawSrc = chap.contentOriginal;
        if (!rawSrc.trim()) continue;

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
        let failedBatches = 0;
        const totalBatches = Math.ceil(paragraphs.length / 15);

        for (let i = 0; i < paragraphs.length; i += 15) {
          if (signal.aborted) break;
          const batch = paragraphs.slice(i, i + 15);
          try {
            const tr = await SmartFreeTranslator.translateTexts(batch, detected, targetLang);
            if (tr.length !== batch.length || checkTranslation(batch,tr,targetLang).length) {
              failedBatches++;
              break;
            }
            outParas.push(...tr);
            succeeded++;
          } catch {
            // Prefetch ngầm không gọi LLM/GPU để nhường trọn slot cho độc giả đang đọc trực tiếp
            failedBatches++;
            break;
          }
          if (i + 15 < paragraphs.length && !signal.aborted) {
            await new Promise((r) => setTimeout(r, 80));
          }
        }

        // [V34-B26] Chỉ ghi cache DB khi 100% batch dịch thành công, tuyệt đối không lưu bản dịch lỗi nửa chừng!
        if (!signal.aborted && totalBatches > 0 && failedBatches === 0 && succeeded === totalBatches) {
          const finalText = postprocessAfterTranslation(outParas.join("\n\n"));
          if (finalText.length > cleaned.length * 0.2) {
            await saveCachedChapterTranslation(chap, targetLang, translatedTitle, finalText);
          }
        }
      }
    } catch {
      if (!signal.aborted) console.warn("[SlidingPrefetch/Novel] Prefetch failed");
    }
  }

  private static async runMangaWindow(
    signal: AbortSignal,
    storyId: string,
    chapters: Array<{ id: string; title: string; chapterNumber: number }>,
    targetLang: string
  ) {
    try {
      for (const meta of chapters) {
        if (signal.aborted) break;
        const images = await prisma.chapterImage.findMany({
          where: { chapterId: meta.id },
          orderBy: { order: "asc" },
          select: { url: true, order: true },
        });
        if (images.length === 0 || signal.aborted) continue;

        // The legacy chapter index only stores URLs; validate source bytes in the batch core.
        const pending = images.map(({url}, pageIdx) => ({pageIdx, imageUrl:url})).filter(p => p.imageUrl);
        let rollingContext = "";
        for (let i = 0; i < pending.length; i += 3) {
          if (signal.aborted || isGpuFocusActive() || freemem() < 1024 ** 3) return;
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
            if (signal.aborted) break;
            for (const r of out.results) {
              if (!r.finalUrl || (r.status !== "COMPLETE" && r.status !== "NO_DIALOGUE")) continue;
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
    } catch {
      if (!signal.aborted) console.warn("[SlidingPrefetch/Manga] Prefetch failed");
    }
  }
}
