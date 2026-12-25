import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import {
  executeMangaScanBatch,
  type PreloadedImageBuffer,
} from "@/lib/manga-scan-batch-core";
import { isGpuFocusActive } from "@/lib/studio/gpu-focus";

// ═══ [V21-PreTranslateTurbo] Dịch sẵn truyện tranh 10 ngôn ngữ tốc độ cao (Chapter-First + Song song 2 pha + 0 tải lại CDN) ═══

export const ALL_MANGA_PRETRANSLATE_LANGS = [
  "vi",
  "en",
  "ja",
  "ko",
  "zh-CN",
  "th",
  "fr",
  "de",
  "es",
  "ru",
] as const;

export function sliceIntoBatches<T>(items: T[], batchSize: number): T[][] {
  const safeSize = Math.max(1, Math.floor(batchSize));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    out.push(items.slice(i, i + safeSize));
  }
  return out;
}

export function resolvePreTranslateLangList(rawLang?: string): {
  label: string;
  langs: string[];
} {
  const trimmed = (rawLang || "vi").trim() || "vi";
  if (trimmed.toLowerCase() === "all") {
    return { label: "ALL (10 NN)", langs: [...ALL_MANGA_PRETRANSLATE_LANGS] };
  }
  return { label: trimmed, langs: [trimmed] };
}

export interface MangaPreTranslateJob {
  id: string;
  storyId: string;
  storyTitle: string;
  targetLang: string;
  targetLangs: string[];
  currentLang: string;
  maxChapters: number;
  status: "RUNNING" | "COMPLETED" | "CANCELLED" | "FAILED";
  totalChapters: number;
  doneChapters: number;
  totalPages: number;
  donePages: number;
  cachedPages: number;
  cdnSaves: number;
  failedPages: number;
  currentChapterTitle: string;
  startedAt: number;
  finishedAt?: number;
  error?: string;
  logs: Array<{ time: string; msg: string; type: "INFO" | "SUCCESS" | "WARN" | "ERROR" }>;
}

interface InternalJobState {
  job: MangaPreTranslateJob;
  controller: AbortController;
}

const g = globalThis as typeof globalThis & {
  __luminaMangaPreTranslateJobs?: Map<string, InternalJobState>;
};
const jobsMap = (g.__luminaMangaPreTranslateJobs ??= new Map<string, InternalJobState>());

function nowLabel(): string {
  return new Date().toLocaleTimeString("vi-VN", { hour12: false });
}

function pushLog(job: MangaPreTranslateJob, msg: string, type: "INFO" | "SUCCESS" | "WARN" | "ERROR" = "INFO") {
  job.logs.push({ time: nowLabel(), msg, type });
  if (job.logs.length > 100) {
    job.logs.splice(0, job.logs.length - 100);
  }
}

export class MangaPreTranslateManager {
  static listJobs(): MangaPreTranslateJob[] {
    return Array.from(jobsMap.values())
      .map((s) => s.job)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 20);
  }

  static getJob(jobId: string): MangaPreTranslateJob | null {
    return jobsMap.get(jobId)?.job || null;
  }

  static getRunningJobForStory(storyId: string, targetLang = "vi"): MangaPreTranslateJob | null {
    for (const { job } of jobsMap.values()) {
      if (job.storyId === storyId && job.targetLang === targetLang && job.status === "RUNNING") {
        return job;
      }
    }
    return null;
  }

  static cancelJob(jobId: string): boolean {
    const state = jobsMap.get(jobId);
    if (!state || state.job.status !== "RUNNING") return false;
    state.controller.abort();
    state.job.status = "CANCELLED";
    state.job.finishedAt = Date.now();
    pushLog(state.job, "⏹ Đã dừng tiến trình dịch sẵn theo yêu cầu Admin.", "WARN");
    return true;
  }

  static async startStoryPreTranslate(params: {
    storyId: string;
    targetLang?: string;
    maxChapters?: number;
  }): Promise<MangaPreTranslateJob> {
    if (/^(1|true)$/i.test(process.env.AI_LOCAL_ONLY ?? "")) {
      throw new Error("Đã tắt dịch sẵn qua mạng trong chế độ cục bộ.");
    }
    const { label: targetLang, langs: targetLangs } = resolvePreTranslateLangList(params.targetLang);
    const maxChapters = params.maxChapters && params.maxChapters > 0 ? Math.min(200, Math.floor(params.maxChapters)) : 0;

    const existing = this.getRunningJobForStory(params.storyId, targetLang);
    if (existing) return existing;

    const story = await prisma.story.findUnique({
      where: { id: params.storyId },
      select: { id: true, title: true, type: true },
    });
    if (!story) {
      throw new Error("Không tìm thấy bộ truyện này.");
    }
    if (story.type !== 1) {
      throw new Error("Tính năng dịch sẵn ảnh chỉ áp dụng cho Truyện tranh (Manga).");
    }

    const chapters = await prisma.chapter.findMany({
      where: { storyId: story.id },
      orderBy: { chapterNumber: "asc" },
      take: maxChapters > 0 ? maxChapters : undefined,
      include: {
        images: {
          orderBy: { order: "asc" },
          select: { url: true, order: true },
        },
      },
    });

    const running = this.getRunningJobForStory(params.storyId, targetLang);
    if (running) return running;
    const pagesPerLang = chapters.reduce((acc, c) => acc + c.images.length, 0);
    const totalPages = pagesPerLang * targetLangs.length;
    const job: MangaPreTranslateJob = {
      id: randomUUID(),
      storyId: story.id,
      storyTitle: story.title,
      targetLang,
      targetLangs,
      currentLang: targetLangs[0],
      maxChapters,
      status: "RUNNING",
      totalChapters: chapters.length * targetLangs.length,
      doneChapters: 0,
      totalPages,
      donePages: 0,
      cachedPages: 0,
      cdnSaves: 0,
      failedPages: 0,
      currentChapterTitle: chapters[0]?.title || "",
      startedAt: Date.now(),
      logs: [],
    };

    const controller = new AbortController();
    // [V37-M04] Giới hạn tối đa 25 job trong bộ nhớ, dọn job đã kết thúc cũ nhất
    if (jobsMap.size >= 25) {
      const oldestDone = Array.from(jobsMap.values())
        .filter((s) => s.job.status !== "RUNNING")
        .sort((a, b) => a.job.startedAt - b.job.startedAt)[0];
      if (oldestDone) jobsMap.delete(oldestDone.job.id);
    }
    jobsMap.set(job.id, { job, controller });
    pushLog(
      job,
      `🚀 [Turbo] Dịch sẵn ${chapters.length} chương × ${targetLangs.length} ngôn ngữ (${totalPages} lượt trang) của "${story.title}" [${targetLangs.join(", ")}]...`,
      "INFO"
    );

    void this.runBackground(job, chapters, controller.signal);
    return job;
  }

  private static async translateSingleChapterLang(opts: {
    job: MangaPreTranslateJob;
    chap: { id: string; title: string; chapterNumber: number; images: Array<{ url: string; order: number }> };
    lang: string;
    batchSize: number;
    chapterBuffers: Map<string, PreloadedImageBuffer>;
    signal: AbortSignal;
  }) {
    const { job, chap, lang, batchSize, chapterBuffers, signal } = opts;
    if (signal.aborted) return;

    const chapLabel = `${chap.title || `Chương ${chap.chapterNumber}`} (${lang.toUpperCase()})`;
    if (chap.images.length === 0) {
      job.doneChapters++;
      return;
    }

    // Only the batch core can verify image bytes and translation settings.
    let incomplete = false;
    const pendingPages: Array<{ pageIdx: number; imageUrl: string }> = [];
    for (let i = 0; i < chap.images.length; i++) {
      if (chap.images[i]?.url) {
        pendingPages.push({ pageIdx: i, imageUrl: chap.images[i].url });
      } else {
        incomplete = true;
        job.failedPages++;
      }
    }

    const batches = sliceIntoBatches(pendingPages, batchSize);
    let rollingContext = "";
    let loggedFocusPause = false;
    for (const slice of batches) {
      // [V32-2] Tạm ngưng mềm tiến trình dịch Manga nền khi Chế độ Tập trung GPU đang hoạt động
      while (!signal.aborted && isGpuFocusActive()) {
        if (!loggedFocusPause) {
          pushLog(job, "⏸ Tạm ngưng mềm để nhường toàn bộ GPU cho Chế độ Tập trung sáng tác...", "WARN");
          loggedFocusPause = true;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (signal.aborted) break;
      if (loggedFocusPause) {
        pushLog(job, "▶ Chế độ Tập trung GPU đã xong — tự động tiếp tục dịch sẵn truyện tranh.", "INFO");
        loggedFocusPause = false;
      }

      try {
        const batchOut = await executeMangaScanBatch({
          pages: slice,
          sourceLang: "auto",
          targetLang: lang,
          storyId: job.storyId,
          chapterId: chap.id,
          qualityMode: "fast",
          forceRefresh: false,
          prevContext: rollingContext,
          signal,
          preloadedBuffers: chapterBuffers,
        });

        if (signal.aborted) break;
        job.cdnSaves += batchOut.cdnCacheReused || 0;
        for (const page of slice) {
          const matches = batchOut.results.filter(r => r.pageIdx === page.pageIdx);
          const r = matches[0];
          if (matches.length === 1 && r.finalUrl &&
              (r.status === "COMPLETE" || r.status === "NO_DIALOGUE")) {
            if (r.cacheHit === "FULL") job.cachedPages++;
            job.donePages++;
            if (Array.isArray(r.bubbles) && r.bubbles.length > 0) {
              const lines = r.bubbles
                .map((b: any) => b.translatedText)
                .filter(Boolean)
                .slice(-3)
                .join(" | ");
              if (lines) rollingContext = lines;
            }
          } else {
            incomplete = true;
            job.failedPages++;
          }
        }
      } catch (batchErr: any) {
        if (signal.aborted) break;
        incomplete = true;
        job.failedPages += slice.length;
        pushLog(
          job,
          `⚠️ Lỗi lô trang ${slice[0].pageIdx + 1}-${slice[slice.length - 1].pageIdx + 1} (${lang}): ${String(batchErr?.message || "").slice(0, 60)}`,
          "WARN"
        );
      }
    }

    if (!signal.aborted && !incomplete) {
      job.doneChapters++;
    } else if (!signal.aborted) {
      pushLog(job, `Chưa dịch đủ ${chapLabel}. Vui lòng thử lại.`, "WARN");
    }
  }

  private static async runBackground(
    job: MangaPreTranslateJob,
    chapters: Array<{ id: string; title: string; chapterNumber: number; images: Array<{ url: string; order: number }> }>,
    signal: AbortSignal
  ) {
    try {
      const PRIMARY_BATCH_SIZE = 4;
      const SECONDARY_BATCH_SIZE = 6; // 6 trang/lô cho 9 ngôn ngữ tái dùng nền inpainted.jpg

      const [primaryLang, ...secondaryLangs] = job.targetLangs;

      // ═══ CHAPTER-FIRST: Xong Chương 1 đủ cả 10 ngôn ngữ trước rồi mới xả RAM sang Chương 2! ═══
      for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
        if (signal.aborted) break;
        const chap = chapters[cIdx];
        const failuresBeforeChapter = job.failedPages;
        const chapName = chap.title || `Chương ${chap.chapterNumber}`;
        const chapterBuffers = new Map<string, PreloadedImageBuffer>();

        try {
          // Pha 1: Ngôn ngữ đầu tiên (VI) -> tải ảnh CDN 1 lần vào chapterBuffers + tạo nền sạch GPU inpainted.jpg
          job.currentLang = primaryLang;
          job.currentChapterTitle = `${chapName} (${primaryLang.toUpperCase()})`;
          pushLog(
            job,
            `⚡ [${cIdx + 1}/${chapters.length}] ${chapName} — Pha 1 (${primaryLang.toUpperCase()})...`,
            "INFO"
          );

          await this.translateSingleChapterLang({
            job,
            chap,
            lang: primaryLang,
            batchSize: PRIMARY_BATCH_SIZE,
            chapterBuffers,
            signal,
          });

          if (signal.aborted) break;

          // Pha 2 tái dùng ảnh trong phạm vi chương.
          if (secondaryLangs.length > 0) {
            pushLog(
              job,
              `🌐 [${cIdx + 1}/${chapters.length}] ${chapName} — Pha 2 (${secondaryLangs.join(", ")})...`,
              "INFO"
            );

            for (const secLang of secondaryLangs) {
              if (signal.aborted) break;
              job.currentLang = secLang;
              job.currentChapterTitle = `${chapName} (${secLang.toUpperCase()})`;
              await this.translateSingleChapterLang({
                job,
                chap,
                lang: secLang,
                batchSize: SECONDARY_BATCH_SIZE,
                chapterBuffers,
                signal,
              });
            }
          }

          if (!signal.aborted && job.failedPages === failuresBeforeChapter) {
            pushLog(
              job,
              `✅ Xong ${chapName} đủ ${job.targetLangs.length} ngôn ngữ (${job.donePages}/${job.totalPages} lượt · tiết kiệm ${job.cdnSaves} lượt tải CDN)`,
              "SUCCESS"
            );
          }
        } finally {
          // Xả RAM buffer ảnh của chương này ngay lập tức
          chapterBuffers.clear();
        }
      }

      if (!signal.aborted) {
        if (job.failedPages || job.donePages !== job.totalPages || !job.totalPages) {
          throw new Error(`Chưa dịch đủ trang (${job.donePages}/${job.totalPages}). Hãy kiểm tra ảnh gốc và thử lại.`);
        }
        job.status = "COMPLETED";
        job.finishedAt = Date.now();
        const sec = ((job.finishedAt - job.startedAt) / 1000).toFixed(1);
        pushLog(
          job,
          `🎉 HOÀN TẤT TURBO "${job.storyTitle}" (${job.targetLang} · ${job.donePages}/${job.totalPages} lượt trong ${sec}s · tiết kiệm ${job.cdnSaves} lượt tải CDN). Độc giả mở ra thấy ngay 0ms!`,
          "SUCCESS"
        );
      }
    } catch (err: any) {
      if (!signal.aborted) {
        job.status = "FAILED";
        job.error = err?.message || "Lỗi tiến trình dịch sẵn";
        job.finishedAt = Date.now();
        pushLog(job, `❌ Tiến trình dừng do lỗi: ${job.error}`, "ERROR");
      }
    }
  }
}
