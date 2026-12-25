import crypto from "crypto";
import fs from "fs";
import path from "path";
import axios from "axios";
import * as cheerio from "cheerio";
import { prisma } from "@/lib/prisma";
import { PuppeteerService } from "@/services/PuppeteerService";
import { cleanScrapedStoryTitle, enrichStoryWithAI } from "@/lib/story-ai-enricher";
import { isSafeExternalUrl } from "@/lib/url-security";
import { revalidateCatalogCaches } from "@/lib/story-delete";
import {
  commitCrawlChapter, completedCrawlChapters, crawlRunKey, filterChapterBanners, finishCrawl,
} from "@/lib/chapter-content";
import {
  mergeStoryMetadataPreservingEdits,
  sanitizeCheckpointMetadata,
  summarizeCrawl,
  type CrawlItemRecord,
} from "@/services/crawl-progress";

export interface CrawlLogEntry {
  time: string;
  message: string;
  type: "INFO" | "SUCCESS" | "WARN" | "ERROR" | "AI";
}

export type CrawlEngineMode = "auto" | "mangadex" | "lncrawl" | "html_turbo";

export interface CrawlJobInput {
  url: string;
  rebuild?: boolean;
  customCookie?: string;
  storyType?: number; // 0 = novel, 1 = manga
  customChapterSelector?: string;
  customContentSelector?: string;
  requireApproval?: boolean;
  aiEnrich?: boolean;
  filterBanners?: boolean;
  crawlEngine?: CrawlEngineMode;
  mangaLang?: string;
  maxChapters?: number;
  userAgent?: string;
}

export interface CrawlJobState {
  id: string;
  url: string;
  title: string;
  storyId: string | null;
  storyType: number;
  crawlEngine: CrawlEngineMode;
  resolvedEngine: string;
  requireApproval: boolean;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED" | "CANCELLED";
  totalChapters: number;
  doneChapters: number;
  skippedChapters: number;
  failedChapters?: number[];
  createdAt: number;
  updatedAt: number;
  logs: CrawlLogEntry[];
  errorMessage?: string;
}

interface InternalJob extends CrawlJobState {
  input: CrawlJobInput;
  cancelled: boolean;
  abortController: AbortController; // [V18-GĐ4] Hủy tức thì các HTTP request đang bay khi bấm Dừng
}

const MAX_CONCURRENT_STORIES = 4;
const CHAPTER_CONCURRENCY = 8;
const MAX_LOGS_PER_JOB = 120;

function decodeHtmlBuffer(data: ArrayBuffer | Buffer, contentTypeHeader?: string): string {
  const ct = String(contentTypeHeader || "").toLowerCase();
  const utf8Text = new TextDecoder("utf-8", { fatal: false }).decode(data);
  const isGbk =
    ct.includes("gbk") ||
    ct.includes("gb2312") ||
    ct.includes("gb18030") ||
    /charset\s*=\s*["']?(?:gbk|gb2312|gb18030)/i.test(utf8Text.slice(0, 2048));
  if (isGbk) {
    try {
      return new TextDecoder("gb18030", { fatal: false }).decode(data);
    } catch {
      try {
        return new TextDecoder("gbk", { fatal: false }).decode(data);
      } catch {
        return utf8Text;
      }
    }
  }
  return utf8Text;
}

const BAD_IMG_KEYWORDS = [
  "logo",
  "avatar",
  "banner",
  "icon",
  "ads",
  "thumb",
  "emoji",
  "emote",
  "sticker",
  "quang-cao",
  "quangcao",
  "shopee",
  "lazada",
  "sponsor",
  "promo",
  "btn",
  "bg",
];

function nowTimeStr() {
  return new Date().toLocaleTimeString("vi-VN", { hour12: false });
}

class CrawlJobManagerImpl {
  private jobs = new Map<string, InternalJob>();
  private queue: string[] = [];
  private activeCount = 0;
  private hydrated = false;

  private checkpointFilePath(): string {
    const baseDir =
      process.env.LUMINA_SCANNER_CHECKPOINT_DIR?.trim() ||
      path.join(process.cwd(), "backups", "scanner-checkpoints");
    return path.join(baseDir, "jobs.json");
  }

  private hydrateFromDisk(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    try {
      const fp = this.checkpointFilePath();
      if (!fs.existsSync(fp)) return;
      const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
      if (!Array.isArray(raw)) return;
      for (const saved of raw.slice(0, 30)) {
        if (!saved?.id || !saved?.url) continue;
        const wasActive = saved.status === "RUNNING" || saved.status === "QUEUED";
        const recoveredStatus: CrawlJobState["status"] = wasActive
          ? saved.doneChapters > 0
            ? "PARTIAL"
            : "FAILED"
          : saved.status;
        const logs: CrawlLogEntry[] = Array.isArray(saved.logs) ? saved.logs.slice(-MAX_LOGS_PER_JOB) : [];
        if (wasActive) {
          logs.push({
            time: nowTimeStr(),
            message: `♻️ Khôi phục sau restart (${saved.doneChapters || 0}/${saved.totalChapters || 0} chương đã lưu). Bấm "Thử lại mục thiếu" để chạy tiếp.`,
            type: "WARN",
          });
        }
        this.jobs.set(saved.id, {
          ...saved,
          status: recoveredStatus,
          logs,
          input: { url: saved.url, storyType: saved.storyType ?? 0, crawlEngine: saved.crawlEngine ?? "auto", requireApproval: Boolean(saved.requireApproval) },
          cancelled: false,
          abortController: new AbortController(),
        });
      }
    } catch {
      // ignore corrupt checkpoint safely
    }
  }

  private persistToDisk(): void {
    try {
      const fp = this.checkpointFilePath();
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      const snapshot = Array.from(this.jobs.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 30)
        .map((j) => {
          const pub = this.toPublic(j);
          // Lọc sạch mọi khóa cookie/token qua sanitizeCheckpointMetadata trước khi ghi đĩa
          return sanitizeCheckpointMetadata(pub as unknown as Record<string, unknown>);
        });
      const tmp = `${fp}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), "utf8");
      fs.renameSync(tmp, fp);
    } catch {
      // best-effort checkpoint write
    }
  }

  public summarizeJobProgress(jobId: string) {
    this.hydrateFromDisk();
    const j = this.jobs.get(jobId);
    if (!j) return null;
    const total = Math.max(j.totalChapters, j.doneChapters + j.skippedChapters);
    const items: CrawlItemRecord[] = [];
    for (let i = 0; i < total; i++) {
      const status =
        i < j.doneChapters
          ? "saved"
          : i < j.doneChapters + j.skippedChapters
          ? "failed"
          : j.status === "CANCELLED"
          ? "cancelled"
          : "pending";
      items.push({ sourceKey: `${j.id}:ch:${i + 1}`, order: i, status });
    }
    return summarizeCrawl(items);
  }

  enqueue(input: CrawlJobInput): CrawlJobState {
    this.hydrateFromDisk();
    const cleanUrl = input.url.trim();
    // [V18-GĐ4] Chống enqueue trùng lặp cùng 1 URL đang QUEUED/RUNNING (tránh 2 worker xóa đè ảnh của nhau)
    for (const existing of this.jobs.values()) {
      if (
        (existing.status === "QUEUED" || existing.status === "RUNNING") &&
        existing.url.replace(/\/+$/, "").toLowerCase() === cleanUrl.replace(/\/+$/, "").toLowerCase()
      ) {
        return this.toPublic(existing);
      }
    }

    const id = `crawl_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const job: InternalJob = {
      id,
      url: cleanUrl,
      title: cleanUrl,
      storyId: null,
      storyType: input.storyType ?? 0,
      crawlEngine: input.crawlEngine ?? "auto",
      resolvedEngine: input.crawlEngine ?? "auto",
      requireApproval: Boolean(input.requireApproval),
      status: "QUEUED",
      totalChapters: 0,
      doneChapters: 0,
      skippedChapters: 0,
      failedChapters: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      logs: [
        {
          time: nowTimeStr(),
          message: "📥 Đã thêm vào hàng đợi cào nền. Bạn có thể rời trang hoặc xếp thêm bộ truyện khác!",
          type: "AI",
        },
      ],
      input,
      cancelled: false,
      abortController: new AbortController(),
    };

    // Giữ tối đa 30 job gần nhất trong bộ nhớ
    if (this.jobs.size >= 30) {
      const oldestFinished = Array.from(this.jobs.values())
        .filter((j) => j.status !== "RUNNING" && j.status !== "QUEUED")
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (oldestFinished) this.jobs.delete(oldestFinished.id);
    }

    this.jobs.set(id, job);
    this.queue.push(id);
    this.persistToDisk();
    this.pump();
    return this.toPublic(job);
  }

  list(): CrawlJobState[] {
    this.hydrateFromDisk();
    return Array.from(this.jobs.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((j) => this.toPublic(j));
  }

  get(id: string): CrawlJobState | null {
    this.hydrateFromDisk();
    const j = this.jobs.get(id);
    return j ? this.toPublic(j) : null;
  }

  cancel(id: string): boolean {
    const j = this.jobs.get(id);
    if (!j) return false;
    j.cancelled = true;
    try {
      j.abortController.abort();
    } catch {}
    if (j.status === "QUEUED") {
      this.queue = this.queue.filter((qid) => qid !== id);
      j.status = "CANCELLED";
      this.log(j, "🛑 Đã hủy tác vụ khi đang chờ trong hàng đợi.", "WARN");
      return true;
    }
    if (j.status === "RUNNING") {
      j.status = "CANCELLED";
      this.log(j, "🛑 Đã gửi tín hiệu Abort — đang dừng tức thì các luồng cào!", "WARN");
      return true;
    }
    this.jobs.delete(id);
    return true;
  }

  clearFinished(): number {
    let removed = 0;
    for (const [id, j] of this.jobs.entries()) {
      if (j.status !== "RUNNING" && j.status !== "QUEUED") {
        this.jobs.delete(id);
        removed++;
      }
    }
    return removed;
  }

  private toPublic(j: InternalJob): CrawlJobState {
    const pub = { ...j } as Partial<InternalJob>;
    delete pub.input;
    delete pub.cancelled;
    delete pub.abortController;
    return {
      ...(pub as CrawlJobState),
      failedChapters: Array.isArray(j.failedChapters) ? [...j.failedChapters] : [],
      logs: [...j.logs],
    };
  }

  private log(job: InternalJob, message: string, type: CrawlLogEntry["type"] = "INFO") {
    job.logs.push({ time: nowTimeStr(), message, type });
    if (job.logs.length > MAX_LOGS_PER_JOB) {
      job.logs.splice(0, job.logs.length - MAX_LOGS_PER_JOB);
    }
    job.updatedAt = Date.now();
    this.persistToDisk();
  }

  private pump() {
    while (this.activeCount < MAX_CONCURRENT_STORIES && this.queue.length > 0) {
      const nextId = this.queue.shift()!;
      const job = this.jobs.get(nextId);
      if (!job || job.cancelled) continue;
      this.activeCount++;
      job.status = "RUNNING";
      job.updatedAt = Date.now();
      this.runJob(job)
        .catch((err) => {
          if (job.cancelled) {
            job.status = "CANCELLED";
            this.log(job, "🛑 Đã dừng tác vụ theo yêu cầu hủy.", "WARN");
            return;
          }
          job.status = "FAILED";
          job.errorMessage = err?.message || "Lỗi không xác định";
          this.log(job, `🚨 LỖI HỆ THỐNG: ${job.errorMessage}`, "ERROR");
        })
        .finally(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          this.pump();
        });
    }
  }

  private async startImport(
    job: InternalJob, storyId: string, manga: boolean, rebuild: boolean,
    chapters: {url:string; title:string}[],
  ) {
    const run = {storyId, jobId: job.id, runKey: crawlRunKey(storyId, manga, chapters, rebuild)};
    const existingDone = await completedCrawlChapters(prisma, run, manga, rebuild);
    job.doneChapters = chapters.filter((_, idx) => existingDone.has(idx + 1)).length;
    if (rebuild) this.log(job, "Ghi đè từng chương sau khi tải thành công. Giữ các chương còn lại.", "WARN");
    if (job.doneChapters) this.log(job, `♻️ Tiếp tục từ ${job.doneChapters} chương đã lưu.`, "AI");
    return {run, existingDone};
  }

  private async upsertStoryMeta(params: {
    url: string;
    title: string;
    author: string;
    description: string;
    coverImage: string;
    storyType: number;
    requireApproval: boolean;
    tags?: string[];
  }) {
    const { url, author, description, coverImage, storyType, requireApproval, tags } = params;
    const cleanTitle = cleanScrapedStoryTitle(params.title) || params.title.trim();
    let story = await prisma.story.findFirst({
      where: { OR: [{ sourceUrl: url }, { title: cleanTitle }, { originalTitle: cleanTitle }] },
    });
    const tagStr = tags && tags.length > 0 ? tags.slice(0, 8).join(", ") : undefined;
    if (story) {
      // [V43-G10] Bảo vệ tuyệt đối metadata đã được biên tập viên sửa tay (không ghi đè title/author/description/coverImage/tags có sẵn)
      const merged = mergeStoryMetadataPreservingEdits(story, {
        title: cleanTitle,
        originalTitle: cleanTitle,
        author,
        description,
        coverImage,
        tags: tagStr,
      });
      story = await prisma.story.update({
        where: { id: story.id },
        data: {
          title: merged.title || story.title,
          originalTitle: merged.originalTitle || story.originalTitle || cleanTitle,
          author: merged.author,
          description: merged.description,
          coverImage: merged.coverImage,
          sourceUrl: url,
          type: storyType,
          ...(merged.tags ? { tags: merged.tags } : {}),
          ...(requireApproval ? { isApproved: false } : {}),
        },
      });
    } else {
      story = await prisma.story.create({
        data: {
          title: cleanTitle,
          originalTitle: cleanTitle,
          author,
          description,
          coverImage,
          sourceUrl: url,
          status: 0,
          type: storyType,
          ...(tagStr ? { tags: tagStr } : {}),
          // [V43-G10] Chưa tự công khai trước khi đối soát hoàn tất ở finalizeJob
          isApproved: false,
        },
      });
    }
    return story;
  }

  private async finalizeJob(params: {
    job: InternalJob;
    story: { id: string; author: string | null; description: string | null; originalTitle?: string | null };
    title: string;
    storyType: number;
    firstChapterSampleText: string;
    useAiEnrich: boolean;
    requireApproval: boolean;
  }) {
    const { job, story, title, storyType, firstChapterSampleText, useAiEnrich, requireApproval } = params;
    let finalTitle = cleanScrapedStoryTitle(title) || title;
    if (useAiEnrich && !job.cancelled && job.doneChapters > 0) {
      this.log(job, `🤖 AI đang dịch tên truyện, phân loại thể loại & tóm tắt nội dung cho "${finalTitle}"...`, "AI");
      const enriched = await enrichStoryWithAI({
        title: story.originalTitle || finalTitle,
        author: story.author || undefined,
        rawDescription: story.description || undefined,
        sampleContent: firstChapterSampleText,
        storyType,
      });
      if (enriched) {
        const cleanOrig = enriched.originalTitle || story.originalTitle || finalTitle;
        const translatedVi = enriched.translatedTitle || finalTitle;
        const hasDistinctOriginal = translatedVi.toLowerCase() !== cleanOrig.toLowerCase();
        // [V43-G10] Chỉ bổ sung trường còn thiếu từ AI Enrich, không ghi đè metadata đã chỉnh sửa tay
        const existingFull = await prisma.story.findUnique({
          where: { id: story.id },
          select: { title: true, originalTitle: true, description: true, category: true, tags: true, mainCharacter: true },
        });
        const mergedAi = mergeStoryMetadataPreservingEdits(existingFull ?? story, {
          title: translatedVi,
          originalTitle: hasDistinctOriginal ? cleanOrig : undefined,
          category: enriched.category,
          tags: enriched.tags,
          description: enriched.description,
          mainCharacter: enriched.mainCharacter,
        });
        finalTitle = mergedAi.title || translatedVi;
        job.title = finalTitle;
        await prisma.story.update({
          where: { id: story.id },
          data: {
            title: finalTitle,
            originalTitle: mergedAi.originalTitle ?? (hasDistinctOriginal ? cleanOrig : null),
            category: mergedAi.category,
            tags: mergedAi.tags,
            description: mergedAi.description,
            ...(mergedAi.mainCharacter ? { mainCharacter: mergedAi.mainCharacter } : {}),
          },
        });
        this.log(
          job,
          hasDistinctOriginal
            ? `✨ AI đã dịch tên "${cleanOrig}" → "${translatedVi}" · Thể loại [${enriched.category}]!`
            : `✨ AI đã gắn thể loại [${enriched.category}] · Tags: ${enriched.tags} và hoàn thiện tóm tắt!`,
          "SUCCESS"
        );
      }
    }

    if (job.cancelled) {
      job.status = "CANCELLED";
      this.log(job, `🛑 Đã dừng cào "${title}" (đã lưu ${job.doneChapters}/${job.totalChapters} chương).`, "WARN");
    } else if (job.doneChapters === 0) {
      job.status = "FAILED";
      job.errorMessage = `Không thể trích xuất nội dung cho bất kỳ chương nào của "${title}".`;
      this.log(
        job,
        `❌ Thất bại: 0/${job.totalChapters} chương trích xuất được nội dung (hãy kiểm tra lại loại Tiểu thuyết/Truyện tranh hoặc dán Cookie vượt Cloudflare).`,
        "ERROR"
      );
      try {
        const chCount = await prisma.chapter.count({ where: { storyId: story.id } });
        if (chCount === 0) {
          await prisma.story.delete({ where: { id: story.id } });
          job.storyId = null;
        }
      } catch {}
    } else if (job.totalChapters > 0 && (job.doneChapters < job.totalChapters || job.skippedChapters > 0)) {
      // [V43-G10] Tuyệt đối KHÔNG báo COMPLETED và KHÔNG tự công khai khi còn chương thiếu/lỗi
      job.status = "PARTIAL";
      const missingCount = Math.max(0, job.totalChapters - job.doneChapters);
      this.log(
        job,
        `⚠️ Nhập thiếu "${finalTitle}" (${job.doneChapters}/${job.totalChapters} chương, thiếu/bỏ qua ${missingCount} chương) — giữ ở trạng thái chờ duyệt để thử lại phần lỗi.`,
        "WARN"
      );
    } else {
      job.status = "COMPLETED";
      if (!requireApproval) {
        await prisma.story.update({ where: { id: story.id }, data: { isApproved: true } }).catch(() => {});
      }
      const statusMsg = requireApproval
        ? `✅ Hoàn tất "${finalTitle}" (${job.doneChapters}/${job.totalChapters} chương) — Đã đưa vào mục Duyệt truyện!`
        : `✅ Hoàn tất & công khai "${finalTitle}" (${job.doneChapters}/${job.totalChapters} chương)!`;
      this.log(job, statusMsg, "SUCCESS");
    }

    revalidateCatalogCaches(story.id);
  }

  private async runMangaDexJob(
    job: InternalJob,
    aiServiceBase: string,
    pyHeaders: Record<string, string>,
    mangaLang: string,
    maxChapters: number,
    rebuild: boolean,
    requireApproval: boolean,
    useAiEnrich: boolean
  ): Promise<void> {
    job.resolvedEngine = "MangaDex API v5";
    job.storyType = 1;
    this.log(job, `📚 [MangaDex API v5] Đang lấy metadata & danh sách chương (ngôn ngữ: ${mangaLang.toUpperCase()})...`, "AI");

    const metaRes = await axios.post(
      `${aiServiceBase}/api/v1/crawl/mangadex/metadata`,
      { url: job.url, lang: mangaLang, max_chapters: maxChapters },
      { timeout: 30000, headers: pyHeaders }
    );
    const data = metaRes.data;
    if (!data?.ok || !Array.isArray(data?.chapters) || data.chapters.length === 0) {
      throw new Error(data?.error || "Không tìm thấy chương đọc trực tuyến nào trên MangaDex.");
    }

    const m = data.manga || {};
    const title = String(m.title || "Truyện MangaDex").trim();
    const author = String(m.author || "Đang cập nhật").trim();
    const description = String(m.description || "Đang cập nhật...").trim().slice(0, 2000);
    const coverImage =
      String(m.coverUrl || "").trim() ||
      "https://images.unsplash.com/photo-1543002588-bfa74002ed7e?w=300";
    const chapters: Array<{ id: string; title: string; url: string }> = data.chapters;

    job.title = title;
    this.log(
      job,
      `📖 Nhận diện MangaDex: "${title}" — Tác giả: ${author} (${chapters.length} chương · ngôn ngữ: ${String(data.usedLang || mangaLang).toUpperCase()})`,
      "SUCCESS"
    );

    const story = await this.upsertStoryMeta({
      url: job.url,
      title,
      author,
      description,
      coverImage,
      storyType: 1,
      requireApproval,
      tags: Array.isArray(m.tags) ? m.tags : [],
    });
    job.storyId = story.id;
    job.totalChapters = chapters.length;

    const {run, existingDone} = await this.startImport(job, story.id, true, rebuild, chapters);

    const pendingIndices = chapters
      .map((_, idx) => idx)
      .filter((idx) => !existingDone.has(idx + 1));

    const BATCH_SIZE = 15;
    for (let start = 0; start < pendingIndices.length && !job.cancelled; start += BATCH_SIZE) {
      const idxSlice = pendingIndices.slice(start, start + BATCH_SIZE);
      const reqChaps = idxSlice.map((i) => ({
        id: chapters[i].id,
        url: chapters[i].url,
        title: chapters[i].title,
      }));
      const before = job.doneChapters + job.skippedChapters;
      try {
        const imgRes = await axios.post(
          `${aiServiceBase}/api/v1/crawl/mangadex/chapter-images`,
          { chapters: reqChaps, data_saver: false },
          { timeout: 120000, headers: pyHeaders }
        );
        const pyChaps: any[] = Array.isArray(imgRes.data?.chapters) ? imgRes.data.chapters : [];
        for (let j = 0; j < idxSlice.length && !job.cancelled; j++) {
          const globalIdx = idxSlice[j];
          const chData = pyChaps[j];
          const chap = chapters[globalIdx];
          const imgs: string[] = Array.isArray(chData?.images) ? chData.images : [];
          if (!chData?.ok || imgs.length === 0) {
            job.skippedChapters++;
            continue;
          }
          await commitCrawlChapter(prisma, run, globalIdx + 1, chap.title, {images: imgs});
          job.doneChapters++;
        }
        this.log(
          job,
          `📡 Tiến độ MangaDex: ${job.doneChapters}/${chapters.length} chương sạch (⚠️ ${job.skippedChapters} bỏ qua)`,
          "INFO"
        );
      } catch (err: any) {
        job.skippedChapters += idxSlice.length - (job.doneChapters + job.skippedChapters - before);
        this.log(job, `⚠️ Lỗi lô MangaDex: ${String(err?.message || "").slice(0, 70)}`, "WARN");
      }
    }

    if (!job.cancelled && job.doneChapters === job.totalChapters) await finishCrawl(prisma, run.runKey);
    await this.finalizeJob({
      job,
      story,
      title,
      storyType: 1,
      firstChapterSampleText: description,
      useAiEnrich,
      requireApproval,
    });
  }

  private async runLnCrawlJob(
    job: InternalJob,
    aiServiceBase: string,
    pyHeaders: Record<string, string>,
    maxChapters: number,
    rebuild: boolean,
    requireApproval: boolean,
    useAiEnrich: boolean,
    allowGeneric: boolean
  ): Promise<boolean> {
    this.log(job, "📖 [lncrawl] Kiểm tra bộ adapter tiểu thuyết mã nguồn mở.", "AI");
    let inspectData: any = null;
    try {
      const res = await axios.post(
        `${aiServiceBase}/api/v1/crawl/lncrawl/inspect`,
        { url: job.url, max_chapters: maxChapters, allow_generic: allowGeneric },
        { timeout: 14000, headers: pyHeaders }
      );
      inspectData = res.data;
    } catch {
      return false;
    }

    if (!inspectData?.ok || !Array.isArray(inspectData?.chapters) || inspectData.chapters.length === 0) {
      this.log(
        job,
        `ℹ️ lncrawl chưa khớp adapter (${inspectData?.error || "không hỗ trợ"}) → tự chuyển sang Web HTML Turbo (curl_cffi)...`,
        "INFO"
      );
      return false;
    }

    job.resolvedEngine = `lncrawl (${inspectData.domain || "adapter"})`;
    const n = inspectData.novel || {};
    const title = String(n.title || "Truyện lncrawl").trim();
    const author = String(n.author || "Đang cập nhật").trim();
    const description = String(n.description || "Đang cập nhật...").trim().slice(0, 2000);
    const coverImage =
      String(n.coverUrl || "").trim() ||
      "https://images.unsplash.com/photo-1543002588-bfa74002ed7e?w=300";
    const chapters: Array<{ url: string; title: string }> = inspectData.chapters;

    job.title = title;
    this.log(job, `📖 [lncrawl] Nhận diện: "${title}" — ${chapters.length} chương!`, "SUCCESS");

    const story = await this.upsertStoryMeta({
      url: job.url,
      title,
      author,
      description,
      coverImage,
      storyType: 0,
      requireApproval,
      tags: Array.isArray(n.tags) ? n.tags : [],
    });
    job.storyId = story.id;
    job.totalChapters = chapters.length;

    const {run, existingDone} = await this.startImport(job, story.id, false, rebuild, chapters);

    const pendingIndices = chapters
      .map((_, idx) => idx)
      .filter((idx) => !existingDone.has(idx + 1));

    let firstChapterSampleText = "";
    const BATCH_SIZE = 20;
    for (let start = 0; start < pendingIndices.length && !job.cancelled; start += BATCH_SIZE) {
      const idxSlice = pendingIndices.slice(start, start + BATCH_SIZE);
      const reqChaps = idxSlice.map((i) => ({ url: chapters[i].url, title: chapters[i].title }));
      const before = job.doneChapters + job.skippedChapters;
      try {
        const chRes = await axios.post(
          `${aiServiceBase}/api/v1/crawl/lncrawl/fetch-chapters`,
          { novel_url: job.url, chapters: reqChaps },
          { timeout: 120000, headers: pyHeaders }
        );
        const pyChaps: any[] = Array.isArray(chRes.data?.chapters) ? chRes.data.chapters : [];
        for (let j = 0; j < idxSlice.length && !job.cancelled; j++) {
          const globalIdx = idxSlice[j];
          const chData = pyChaps[j];
          const chap = chapters[globalIdx];
          const txt = String(chData?.content || "").trim();
          if (!chData?.ok || txt.length < 40) {
            job.skippedChapters++;
            continue;
          }
          if (!firstChapterSampleText) firstChapterSampleText = txt.slice(0, 1500);
          await commitCrawlChapter(prisma, run, globalIdx + 1, chap.title, {text: txt});
          job.doneChapters++;
        }
        this.log(
          job,
          `📡 Tiến độ lncrawl: ${job.doneChapters}/${chapters.length} chương (⚠️ ${job.skippedChapters} bỏ qua)`,
          "INFO"
        );
      } catch (err: any) {
        job.skippedChapters += idxSlice.length - (job.doneChapters + job.skippedChapters - before);
        this.log(job, `⚠️ Lỗi lô lncrawl: ${String(err?.message || "").slice(0, 70)}`, "WARN");
      }
    }

    if (!job.cancelled && job.doneChapters === job.totalChapters) await finishCrawl(prisma, run.runKey);
    await this.finalizeJob({
      job,
      story,
      title,
      storyType: 0,
      firstChapterSampleText,
      useAiEnrich,
      requireApproval,
    });
    return true;
  }

  private async runJob(job: InternalJob) {
    const {
      rebuild = false,
      customCookie = "",
      customChapterSelector = "",
      customContentSelector = "",
      requireApproval = false,
      aiEnrich = true,
      crawlEngine = "auto",
      mangaLang = "vi",
      maxChapters = 0,
      userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    } = job.input;
    let storyType = job.input.storyType ?? 0;

    const url = job.url;
    const lowUrl = url.toLowerCase();
    const aiServiceBase = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001").replace(/\/+$/, "");
    const aiSecret = process.env.AI_SERVICE_SECRET || "";
    const pyHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      ...(aiSecret ? { "X-Internal-API-Key": aiSecret } : {}),
    };

    const isMangaDexLink = /mangadex\.org\/(title|manga)\//i.test(url);
    const isRawUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.trim());

    // Tự động nhận diện đúng loại nội dung (Tiểu thuyết Chữ vs Truyện tranh Manga) theo tên miền phổ biến
    // tránh tình trạng dán web chữ như piaotia.com nhưng quên chuyển nút sang Tiểu thuyết gây treo!
    const KNOWN_NOVEL_HOST_RE =
      /(piaotia\.|biquge|bqg|69shu|uukanshu|qidian|truyenfull|metruyencv|tangthuvien|truyencv|sstruyen|truyenyy|webtruyen|dtruyen|syosetu|kakuyomu|novelfull|novelbin|lightnovelpub|royalroad|wuxiaworld|scribblehub|readnovelfull|ranobes|freewebnovel)/i;
    const KNOWN_MANGA_HOST_RE =
      /(mangadex\.org|truyenqq|nettruyen|nhattruyen|cmanga|otruyen|blogtruyen|mangakakalot|manganato|mangabuddy|asuracomic|reaperscans)/i;

    if (storyType === 1 && KNOWN_NOVEL_HOST_RE.test(lowUrl)) {
      storyType = 0;
      job.storyType = 0;
      this.log(job, "🔄 Tự động nhận diện trang Tiểu thuyết (Chữ) — đã chuyển sang chế độ cào chữ tốc độ cao!", "AI");
    } else if (storyType === 0 && KNOWN_MANGA_HOST_RE.test(lowUrl)) {
      storyType = 1;
      job.storyType = 1;
      this.log(job, "🔄 Tự động nhận diện trang Truyện tranh (Manga) — đã chuyển sang chế độ cào ảnh!", "AI");
    }

    // ═══ OPTION 2: MANGADEX OFFICIAL API V5 ═══
    if (isMangaDexLink || (crawlEngine === "mangadex" && isRawUuid)) {
      await this.runMangaDexJob(
        job,
        aiServiceBase,
        pyHeaders,
        mangaLang,
        maxChapters,
        rebuild,
        requireApproval,
        aiEnrich !== false
      );
      return;
    }
    if (crawlEngine === "mangadex" && !isMangaDexLink) {
      this.log(job, "🔄 Link không thuộc mangadex.org — tự động định tuyến sang Web HTML Turbo (curl_cffi)!", "AI");
    }

    // ═══ OPTION 3: LNCRAWL (TIỂU THUYẾT ĐA NGUỒN MÃ NGUỒN MỞ) ═══
    // Bỏ qua lncrawl với piaotia.com (lỗi SSL cũ trên requests) để vào thẳng curl_cffi <1s
    const skipLncrawlAuto = /piaotia\./i.test(lowUrl);
    if (crawlEngine === "lncrawl" || (crawlEngine === "auto" && storyType === 0 && !skipLncrawlAuto)) {
      const handled = await this.runLnCrawlJob(
        job,
        aiServiceBase,
        pyHeaders,
        maxChapters,
        rebuild,
        requireApproval,
        aiEnrich !== false,
        crawlEngine === "lncrawl"
      );
      if (handled) return;
    }

    // ═══ OPTION 4: WEB HTML TURBO (curl_cffi HTTP/2 + Adaptive Backoff + Phân trang + Smart Resume) ═══
    job.resolvedEngine = "Web HTML Turbo (curl_cffi)";
    this.log(job, `🚀 [Web HTML Turbo] Bắt đầu cào nền đa luồng (${CHAPTER_CONCURRENCY} luồng/bộ)`, "AI");

    const buildHeaders = (referer: string) => {
      const h: Record<string, string> = {
        "User-Agent": userAgent,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
        Referer: referer,
      };
      if (customCookie) h["Cookie"] = customCookie;
      return h;
    };

    const isCloudflareBlocked = (htmlContent: string): boolean => {
      if (!htmlContent) return false;
      const lower = htmlContent.toLowerCase();
      return (
        lower.includes("just a moment...") ||
        lower.includes("attention required! | cloudflare") ||
        lower.includes("cf-browser-verification") ||
        lower.includes("cf_challenge") ||
        htmlContent.includes("_cf_chl_opt")
      );
    };

    const origin = new URL(url).origin;
    let tocPages: Array<{ url: string; html: string }> = [];
    let html = "";

    // Ưu tiên Python curl_cffi HTTP/2 + Tự động phân trang mục lục (tối đa 12 trang cho Tiểu thuyết, 3 trang cho Truyện tranh)
    try {
      const pyTocRes = await axios.post(
        `${aiServiceBase}/api/v1/crawl/fetch-paginated-toc`,
        {
          url,
          referer: origin,
          cookie: customCookie || "",
          user_agent: userAgent || "",
          max_pages: storyType === 0 ? 12 : 3,
          allow_playwright: true,
        },
        { timeout: 35000, headers: pyHeaders }
      );
      if (pyTocRes.data?.ok && Array.isArray(pyTocRes.data?.pages) && pyTocRes.data.pages.length > 0) {
        tocPages = pyTocRes.data.pages;
        html = tocPages[0].html;
        if (tocPages.length > 1) {
          this.log(job, `📑 Tự động gom mục lục phân trang: ${tocPages.length} trang (${pyTocRes.data?.engine || "curl_cffi"})!`, "SUCCESS");
        }
      }
    } catch {
      html = "";
    }

    if (!html || isCloudflareBlocked(html)) {
      try {
        const safeCheck = await isSafeExternalUrl(url);
        if (!safeCheck.safe) throw new Error(`SSRF blocked: ${safeCheck.reason}`);
        const res = await axios.get(url, {
          headers: buildHeaders(origin),
          timeout: 20000,
          responseType: "arraybuffer",
          maxRedirects: 3,
          signal: job.abortController.signal,
        });
        html = decodeHtmlBuffer(res.data, String(res.headers?.["content-type"] || ""));
      } catch {
        html = "";
      }
    }

    if (!html || isCloudflareBlocked(html)) {
      this.log(job, "🛡️ Trang nguồn dùng Cloudflare/JS, đang gọi Puppeteer Shared Pool...", "WARN");
      html = await PuppeteerService.getHtml(url, undefined, customCookie, userAgent);
    }

    if (!html || isCloudflareBlocked(html)) {
      throw new Error("Không thể tải trang truyện gốc (Cloudflare chặn hoặc link lỗi).");
    }
    if (tocPages.length === 0) {
      tocPages = [{ url, html }];
    }

    const $ = cheerio.load(html);
    let title = (
      $("h1.title-detail").text() ||
      $("h1").first().text() ||
      $('meta[property="og:title"]').attr("content") ||
      $("title").text().split("-")[0] ||
      "Truyện chưa rõ tên"
    ).trim();
    title = title
      .replace(/\s*\[Tới (Chương|Chap)\s*\d+\]\s*-\s*(NetTruyen|TruyenQQ)/gi, "")
      .replace(/\s*-\s*(NetTruyen|TruyenQQ)\s*$/i, "")
      .trim();

    const author = (
      $(".author .col-xs-8, .author a, [itemprop='author'], .author-name").first().text() || "Đang cập nhật"
    ).trim();
    const description = (
      $(".detail-content p, .story-detail-info, .summary, meta[name='description']").first().attr("content") ||
      $(".detail-content, .story-detail-info").first().text() ||
      "Đang cập nhật..."
    )
      .trim()
      .slice(0, 2000);
    // ═══ [V18-Fix2] Trích xuất ảnh bìa thông minh 3 tầng (Meta -> 20+ Selector + Lazy-src -> Heuristic chấm điểm theo Book ID / tỷ lệ bìa dọc!) ═══
    const pickImgAttr = (el: any): string => {
      return (
        el.attr("data-original") ||
        el.attr("data-src") ||
        el.attr("data-lazy-src") ||
        el.attr("data-echo") ||
        el.attr("src") ||
        ""
      ).trim();
    };
    const isJunkCoverUrl = (u: string): boolean => {
      const low = u.toLowerCase();
      return (
        !u ||
        low.startsWith("data:") ||
        /\.(svg|ico)(\?|$)/i.test(low) ||
        /(logo|favicon|icon|avatar|dian\.gif|jia\.gif|xh\.gif|friend\.gif|banner|advert|loading|spinner|spacer|blank|pixel|qrcode|wechat)/i.test(low)
      );
    };
    const resolveAbsUrl = (raw: string): string => {
      const s = (raw || "").trim();
      if (!s) return "";
      if (s.startsWith("//")) return `https:${s}`;
      if (s.startsWith("http://") || s.startsWith("https://")) return s;
      try {
        return new URL(s, origin).href;
      } catch {
        return "";
      }
    };

    let rawCover =
      $('meta[property="og:image"]').attr("content") ||
      $('meta[name="og:image"]').attr("content") ||
      $('meta[property="og:novel:image"]').attr("content") ||
      $('meta[name="twitter:image"]').attr("content") ||
      $('link[rel="image_src"]').attr("href") ||
      "";
    if (isJunkCoverUrl(rawCover)) rawCover = "";

    if (!rawCover) {
      const coverSelectors = [
        ".detail-info img",
        ".book_avatar img",
        ".book-img img",
        ".book_img img",
        "#fmimg img",
        ".info-holder img",
        ".summary_image img",
        ".novel-cover img",
        ".story-cover img",
        ".book-info img",
        ".thumbnail img",
        ".cover img",
        ".pic img",
        ".imgbox img",
        'img[itemprop="image"]',
      ];
      for (const sel of coverSelectors) {
        const cand = pickImgAttr($(sel).first());
        if (cand && !isJunkCoverUrl(cand)) {
          rawCover = cand;
          break;
        }
      }
    }

    if (!rawCover) {
      // Tầng 3: Chấm điểm Heuristic trên toàn bộ thẻ <img> (giải quyết triệt để piaotia.com, biquge, 69shu, trang bảng HTML không có class bìa!)
      const idMatch = url.match(/\/(?:bookinfo|html|book|novel|info)\/(?:\d+\/)?(\d+)(?:\.html|\/|$)/i);
      const bookId = idMatch?.[1] || "";
      const normTitle = title.toLowerCase().replace(/\s+/g, "");
      let bestScore = 0;
      let bestSrc = "";

      $("img").each((_, elem) => {
        const el = $(elem);
        const src = pickImgAttr(el);
        if (!src || isJunkCoverUrl(src)) return;
        const abs = resolveAbsUrl(src);
        if (!abs) return;

        let score = 0;
        if (bookId && (abs.includes(`/${bookId}/`) || abs.includes(`/${bookId}s.`) || abs.includes(`/${bookId}.`))) {
          score += 120;
        }
        const alt = (el.attr("alt") || "").trim().toLowerCase().replace(/\s+/g, "");
        if (alt && normTitle.length >= 2 && (alt === normTitle || (alt.includes(normTitle) && !alt.includes("点击阅读")))) {
          score += 65;
        }
        if (/\/(files\/article\/image|cover|covers|book|novel|uploads|thumb)/i.test(abs)) {
          score += 35;
        }
        const wAttr = parseInt(el.attr("width") || "0", 10);
        const hAttr = parseInt(el.attr("height") || "0", 10);
        if (wAttr >= 70 && hAttr >= 90 && hAttr > wAttr) {
          score += 40;
        }
        const inSidebar = el.closest("nav, header, footer, .nav, .header, .footer, .recommend, .hot, .rank, .top").length > 0;
        if (inSidebar && !(bookId && abs.includes(bookId))) {
          score -= 60;
        }
        if (score > bestScore) {
          bestScore = score;
          bestSrc = abs;
        }
      });

      if (bestScore >= 40 && bestSrc) {
        rawCover = bestSrc;
      } else {
        // Hỗ trợ trực tiếp link mục lục piaotia (/html/<dir>/<bookId>/) khi trang mục lục không gắn thẻ <img> bìa
        const piaoMatch = url.match(/piaotia\.com\/(?:html|bookinfo)\/(\d+)\/(\d+)/i);
        if (piaoMatch) {
          rawCover = `https://www.piaotia.com/files/article/image/${piaoMatch[1]}/${piaoMatch[2]}/${piaoMatch[2]}s.jpg`;
        }
      }
    }

    const coverImage = resolveAbsUrl(rawCover) || "https://images.unsplash.com/photo-1543002588-bfa74002ed7e?w=300";

    job.title = title;
    this.log(job, `📖 Nhận diện truyện: "${title}" — Tác giả: ${author}`, "SUCCESS");

    // ═══ [V18-GĐ4] Mở rộng bộ selector đa nền tảng (Madara WP, TruyenFull, SSTruyen, Trung/Nhật/Hàn) + Smart Cluster TOC ═══
    const listSelectors = customChapterSelector
      ? [customChapterSelector]
      : [
          "#nt_listchapter ul li a",
          ".list-chapter ul li a",
          "#list-chapter a",
          ".works-chapter-list a",
          ".works-chapter-item a",
          ".list_chapter a",
          ".listchap a",
          "ul.list-chap a",
          ".chapter-item a",
          ".chapter-list a",
          "#chapter-list a",
          "li.wp-manga-chapter a",
          "ul.main.version-chap li a",
          ".l-chapters a",
          ".centent ul li a",
          ".listmain dd a",
          ".box_con dd a",
          "#list dd a",
          ".chapterlist dd a",
        ];

    let chapterLinks: { title: string; href: string }[] = [];
    // Nếu trang thứ 2 là trang Mục lục đầy đủ (vd piaotia /html/4/4970/index.html), ưu tiên lấy chương từ trang đó trước!
    const orderedTocPages = tocPages.length > 1 && /\/html\/\d+\/\d+\//i.test(tocPages[1].url)
      ? tocPages.slice(1)
      : tocPages;

    for (const tocPage of orderedTocPages) {
      const $p = tocPage.html === html ? $ : cheerio.load(tocPage.html);
      const pageBase = tocPage.url || origin;
      const pageLinks: { title: string; href: string }[] = [];
      for (const sel of listSelectors) {
        const els = $p(sel).toArray();
        if (els.length > 0) {
          for (const el of els) {
            const href = $p(el).attr("href") || "";
            const text = $p(el).text().trim().replace(/\s+/g, " ");
            if (!href || href.includes("javascript:") || href === "#") continue;
            try {
              const abs = new URL(href, pageBase).href;
              pageLinks.push({ title: text || abs, href: abs });
            } catch {}
          }
          if (pageLinks.length > 2) break;
        }
      }

      if (pageLinks.length === 0) {
        const storyPath = new URL(pageBase).pathname.replace(/\/index\.html$/i, "").replace(/\/$/, "");
        $p("a[href]").each((_, el) => {
          const href = $p(el).attr("href") || "";
          const text = $p(el).text().trim().replace(/\s+/g, " ");
          if (!href || href.includes("javascript:") || href === "#") return;
          if ($p(el).closest(".comment, .comments, .comment-list, .comment-content, #comments").length > 0) return;
          if (
            /(?:\/|-)(chuong|chapter|chap|ep|episode|tap)-?\d+/i.test(href) ||
            /\/c-?\d+/i.test(href) ||
            /^\d{5,}\.html$/i.test(href) ||
            (storyPath && href.includes(storyPath + "/"))
          ) {
            try {
              pageLinks.push({ title: text || href, href: new URL(href, pageBase).href });
            } catch {}
          }
        });
      }

      // [V18-GĐ4] Smart URL-Prefix Cluster Fallback cho các trang web lạ không trùng selector cố định
      if (pageLinks.length < 3) {
        const prefixGroups = new Map<string, { title: string; href: string }[]>();
        const pageOrigin = new URL(pageBase).origin;
        $p("a[href]").each((_, el) => {
          const href = ($p(el).attr("href") || "").trim();
          const text = $p(el).text().trim().replace(/\s+/g, " ");
          if (!href || !text || text.length < 2 || text.length > 140) return;
          if (href.startsWith("javascript:") || href === "#") return;
          if ($p(el).closest("nav, header, footer, .comment, .comments, #comments, .sidebar, .menu").length > 0) return;
          try {
            const u = new URL(href, pageBase);
            if (u.origin !== pageOrigin) return;
            const segs = u.pathname.split("/").filter(Boolean);
            if (segs.length < 2) return;
            const last = segs[segs.length - 1];
            if (!/\d/.test(last)) return;
            const prefix = "/" + segs.slice(0, -1).join("/");
            const arr = prefixGroups.get(prefix) || [];
            arr.push({ title: text, href: u.href });
            prefixGroups.set(prefix, arr);
          } catch {}
        });
        let bestCluster: { title: string; href: string }[] = [];
        for (const arr of prefixGroups.values()) {
          if (arr.length > bestCluster.length) bestCluster = arr;
        }
        if (bestCluster.length >= 3 && bestCluster.length > pageLinks.length) {
          pageLinks.length = 0;
          pageLinks.push(...bestCluster);
        }
      }
      chapterLinks.push(...pageLinks);
    }

    // Deduplicate + đảo chiều nếu đang từ mới -> cũ
    const seenHref = new Set<string>();
    chapterLinks = chapterLinks.filter((c) => {
      if (seenHref.has(c.href)) return false;
      seenHref.add(c.href);
      return true;
    });

    if (chapterLinks.length > 1) {
      const firstNum = parseInt(chapterLinks[0].title.match(/\d+/)?.[0] || "-1", 10);
      const lastNum = parseInt(chapterLinks[chapterLinks.length - 1].title.match(/\d+/)?.[0] || "-1", 10);
      if (firstNum > -1 && lastNum > -1 && firstNum > lastNum) {
        chapterLinks.reverse();
      }
    }

    if (maxChapters > 0 && chapterLinks.length > maxChapters) {
      chapterLinks = chapterLinks.slice(0, maxChapters);
    }

    if (chapterLinks.length === 0) {
      throw new Error(
        "Không tìm thấy danh sách chương nào trên trang nguồn (trang web này có thể đã gỡ/khóa đọc trên web sang App di động như dilib.vn, hoặc cần nhập Custom Chapter Selector)."
      );
    }

    // Chỉ tạo hoặc cập nhật Story khi đã xác nhận có danh sách chương hợp lệ
    const story = await this.upsertStoryMeta({
      url,
      title,
      author,
      description,
      coverImage,
      storyType,
      requireApproval,
    });
    job.storyId = story.id;

    const {run, existingDone} = await this.startImport(job, story.id, storyType === 1, rebuild, chapterLinks.map(c => ({url:c.href, title:c.title})));

    const pendingIndices = chapterLinks
      .map((_, idx) => idx)
      .filter((idx) => !existingDone.has(idx + 1));

    job.totalChapters = chapterLinks.length;
    this.log(
      job,
      `📋 Tổng ${chapterLinks.length} chương (${pendingIndices.length} chương cần cào). Bắt đầu tải song song ${CHAPTER_CONCURRENCY} luồng...`,
      "INFO"
    );

    // Theo dõi tần suất URL ảnh xuyên chương để tự phát hiện & lọc sạch ảnh quảng cáo (vd Shopee banner)
    const imgUrlChapterFreq = new Map<string, number>();
    const importedImages: string[] = [];

    const extractMangaImages = (chapHtml: string): string[] => {
      const $c = cheerio.load(chapHtml);
      $c("script, style, iframe, .ads, .adv, .banner, .social-share, nav, header, footer, .comments, #comments").remove();

      let imgEls: any[] = [];
      const selectors = customContentSelector
        ? [customContentSelector]
        : [
            ".page-chapter img",
            ".chapter_content img",
            ".reading-detail img",
            ".chapter-content img",
            "#chapter-content img",
            ".vung_doc img",
            ".vung-doc img",
            ".container-chapter-reader img",
            ".box-chap img",
            ".read-content img",
          ];

      for (const sel of selectors) {
        const found = $c(sel).toArray();
        if (found.length > 1) {
          imgEls = found;
          break;
        }
      }
      if (imgEls.length === 0) {
        imgEls = $c("main img, article img, .content img").toArray();
      }

      let urls = imgEls
        .map(
          (el) =>
            $c(el).attr("data-cdn") ||
            $c(el).attr("data-original") ||
            $c(el).attr("data-src") ||
            $c(el).attr("data-lazy-src") ||
            $c(el).attr("src") ||
            ""
        )
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !s.startsWith("data:"))
        .map((s) => {
          if (s.startsWith("//")) return "https:" + s;
          if (s.startsWith("/")) return new URL(s, origin).href;
          return s;
        })
        .filter((s) => s.startsWith("http"))
        .filter((s) => !BAD_IMG_KEYWORDS.some((kw) => s.toLowerCase().includes(kw)));

      // Lọc ảnh quảng cáo chèn lẫn từ host gốc (/media/images/) khi trang truyện thật nằm trên CDN riêng
      const hostCounts = new Map<string, number>();
      for (const u of urls) {
        try {
          const h = new URL(u).hostname;
          hostCounts.set(h, (hostCounts.get(h) || 0) + 1);
        } catch {}
      }
      if (hostCounts.size > 1) {
        let dominantHost = "";
        let maxCnt = 0;
        for (const [h, cnt] of hostCounts.entries()) {
          if (cnt > maxCnt) {
            maxCnt = cnt;
            dominantHost = h;
          }
        }
        if (maxCnt >= 5) {
          urls = urls.filter((u) => {
            try {
              const parsed = new URL(u);
              // Giữ các ảnh cùng host chính hoặc có cấu trúc /chapter/ /chap/; loại /media/images/*.webp quảng cáo
              if (parsed.hostname === dominantHost) return true;
              if (parsed.pathname.includes("/media/images/")) return false;
              return true;
            } catch {
              return true;
            }
          });
        }
      }

      // Deduplicate theo filename
      const seen = new Set<string>();
      return urls.filter((u) => {
        const fname = u.split("/").pop()?.split("?")[0] || u;
        if (seen.has(fname)) return false;
        seen.add(fname);
        return true;
      });
    };

    const extractNovelText = (chapHtml: string): string => {
      const $c = cheerio.load(chapHtml);
      $c("script, style, noscript, nav, header, footer, .ads, .comments, .breadcrumb, .navigation").remove();
      const selectors = customContentSelector
        ? [customContentSelector]
        : [
            "#txtcontent",
            ".readcotent",
            "#chaptercontent",
            "#book_text",
            ".chapter-c",
            ".chapter-content",
            ".read-content",
            ".box-chap",
            "#content",
            ".reading-detail",
          ];
      for (const sel of selectors) {
        const node = $c(sel).first();
        if (node.length > 0) {
          node.find("br, p, div").each((_, el) => {
            $c(el).prepend("\n");
          });
          const txt = node.text().replace(/\n{3,}/g, "\n\n").trim();
          if (txt.length >= 60) return txt;
        }
      }
      return $c("p")
        .map((_, el) => $c(el).text().trim())
        .get()
        .filter((t) => t.length > 25)
        .join("\n\n");
    };

    // ═══ V16 PYTHON HTTP/2 FAST BATCH ENGINE + TRAFILATURA + 4-LAYER PHASH BANNER FILTER ═══
    const aiServiceUrl = process.env.AI_SERVICE_URL || "http://127.0.0.1:8001";
    const aiHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (process.env.AI_SERVICE_SECRET) {
      aiHeaders["X-Internal-API-Key"] = process.env.AI_SERVICE_SECRET;
    }

    const useFilterBanners = job.input.filterBanners !== false;
    const useAiEnrich = job.input.aiEnrich !== false;
    let firstChapterSampleText = "";
    const fallbackIndices: number[] = [];

    const pythonHealthy = await axios
      .get(`${aiServiceUrl}/health`, { timeout: 1500 })
      .then((r) => r.status === 200)
      .catch(() => false);

    if (pythonHealthy && !job.cancelled && pendingIndices.length > 0) {
      this.log(
        job,
        `⚡ Kích hoạt Python Web HTML Turbo (curl_cffi HTTP/2 · ${CHAPTER_CONCURRENCY} luồng/bộ${
          storyType === 1 && useFilterBanners ? " + Lọc banner 4 lớp pHash" : " + Trafilatura sạch rác"
        })...`,
        "AI"
      );
      const WAVE_SIZE = 24;
      let autoFlippedToNovel = false;
      for (let start = 0; start < pendingIndices.length && !job.cancelled; start += WAVE_SIZE) {
        const idxSlice = pendingIndices.slice(start, start + WAVE_SIZE);
        const slice = idxSlice.map((idx) => chapterLinks[idx]);
        try {
          const pyRes = await axios.post(
            `${aiServiceUrl}/api/v1/crawl/fetch-chapters-batch`,
            {
              chapters: slice.map((c) => ({ url: c.href, title: c.title })),
              story_type: storyType,
              referer: origin,
              cookie: customCookie || "",
              user_agent: userAgent || "",
              custom_content_selector: customContentSelector || "",
              concurrency: CHAPTER_CONCURRENCY,
              filter_banners: useFilterBanners,
            },
            { timeout: 120000, headers: aiHeaders, signal: job.abortController.signal }
          );
          const pyChapters: any[] = Array.isArray(pyRes.data?.chapters) ? pyRes.data.chapters : [];
          const removedBanners = Number(pyRes.data?.removed_banners || 0);
          if (removedBanners > 0) {
            this.log(job, `🧹 Lọc 4 lớp (pHash + tỷ lệ) đã loại sạch ${removedBanners} ảnh banner/quảng cáo trong đợt này.`, "SUCCESS");
          }

          let waveSaved = 0;
          for (let j = 0; j < idxSlice.length && !job.cancelled; j++) {
            const globalIdx = idxSlice[j];
            const chData = pyChapters[j];
            const chap = chapterLinks[globalIdx];
            if (!chData || !chData.ok) {
              fallbackIndices.push(globalIdx);
              continue;
            }
            if (storyType === 1) {
              const imgs: string[] = Array.isArray(chData.images) ? chData.images : [];
              if (imgs.length === 0) {
                fallbackIndices.push(globalIdx);
                continue;
              }
              const savedId = await commitCrawlChapter(prisma, run, globalIdx + 1, chap.title, {images: imgs});
              importedImages.push(savedId);
              for (const u of new Set(imgs)) {
                imgUrlChapterFreq.set(u, (imgUrlChapterFreq.get(u) || 0) + 1);
              }
              existingDone.add(globalIdx + 1);
              job.doneChapters++;
              waveSaved++;
            } else {
              const txt = String(chData.content || "").trim();
              if (txt.length < 40) {
                fallbackIndices.push(globalIdx);
                continue;
              }
              if (!firstChapterSampleText) firstChapterSampleText = txt.slice(0, 1500);
              await commitCrawlChapter(prisma, run, globalIdx + 1, chap.title, {text: txt});
              existingDone.add(globalIdx + 1);
              job.doneChapters++;
              waveSaved++;
            }
          }

          // Wave-1 Auto-Check: nếu đang chọn Truyện tranh (1) mà cả đợt 1 có 0 ảnh -> thử kiểm tra xem có phải Tiểu thuyết chữ không!
          if (start === 0 && waveSaved === 0 && storyType === 1 && !autoFlippedToNovel && slice.length > 0) {
            try {
              const probeRes = await axios.post(
                `${aiServiceUrl}/api/v1/crawl/fetch-chapters-batch`,
                {
                  chapters: [{ url: slice[0].href, title: slice[0].title }],
                  story_type: 0,
                  referer: origin,
                  cookie: customCookie || "",
                  user_agent: userAgent || "",
                  concurrency: 1,
                  filter_banners: false,
                },
                { timeout: 25000, headers: aiHeaders }
              );
              const probeTxt = String(probeRes.data?.chapters?.[0]?.content || "").trim();
              if (probeTxt.length >= 200) {
                autoFlippedToNovel = true;
                storyType = 0;
                job.storyType = 0;
                fallbackIndices.length = 0;
                await prisma.story.update({ where: { id: story.id }, data: { type: 0 } });
                this.log(job, "🔄 Phát hiện nội dung chữ thuần túy (0 ảnh Manga) — tự động chuyển sang Tiểu thuyết (Chữ) và cào lại từ đầu!", "AI");
                start -= WAVE_SIZE; // lặp lại đợt 0 với storyType = 0
                continue;
              }
            } catch {}
          }

          this.log(
            job,
            `📡 Tiến độ Turbo (${pyRes.data?.engine || "curl_cffi"}): ${job.doneChapters}/${chapterLinks.length} chương xong`,
            "INFO"
          );

          // Anti-Hang Guard: nếu sau 2 đợt đầu (<=48 chương) vẫn 0 chương nào cào được, dừng sớm tránh treo hàng trăm chương
          if (start >= WAVE_SIZE && job.doneChapters === 0 && fallbackIndices.length >= Math.min(pendingIndices.length, WAVE_SIZE * 2)) {
            this.log(
              job,
              `⚠️ Đã kiểm tra ${fallbackIndices.length} chương đầu đều không trích xuất được dữ liệu — chuyển thử tối đa 5 chương mẫu qua trình duyệt thay vì cào treo toàn bộ ${chapterLinks.length} chương.`,
              "WARN"
            );
            fallbackIndices.splice(5);
            break;
          }
        } catch (pyErr: any) {
          this.log(job, `⚠️ Đợt Python Turbo tạm lỗi (${String(pyErr?.message || "").slice(0, 50)}), tự chuyển sang Node Worker...`, "WARN");
          for (const gIdx of idxSlice) {
            if (!existingDone.has(gIdx + 1) && !fallbackIndices.includes(gIdx)) fallbackIndices.push(gIdx);
          }
        }
      }
    } else if (!pythonHealthy) {
      for (const gIdx of pendingIndices) fallbackIndices.push(gIdx);
    }

    // [V19-Crawl429] Node Worker Pool song song có Shared Adaptive 429 Cooldown:
    // Hễ 1 luồng gặp HTTP 429, toàn bộ luồng cùng giãn nhịp (đọc Retry-After hoặc 4s -> 8s -> 15s) & thử lại tới 4 lần!
    let fbCursor = 0;
    let consecutivePuppeteerFails = 0;
    let sharedCooldownUntil = 0;
    let rateLimitHits = 0;
    let lastCooldownLogAt = 0;
    let adaptiveDelayMs = 150;

    const sleepInterruptible = async (ms: number) => {
      const endAt = Date.now() + ms;
      while (!job.cancelled && Date.now() < endAt) {
        await new Promise((r) => setTimeout(r, Math.min(400, endAt - Date.now())));
      }
    };

    const waitSharedCooldown = async () => {
      const remain = sharedCooldownUntil - Date.now();
      if (remain > 0 && !job.cancelled) {
        await sleepInterruptible(remain + Math.floor(Math.random() * 350));
      }
    };

    const worker = async () => {
      while (!job.cancelled) {
        const pos = fbCursor++;
        if (pos >= fallbackIndices.length) break;
        const idx = fallbackIndices[pos];
        const chap = chapterLinks[idx];

        await waitSharedCooldown();
        if (job.cancelled) break;

        // Nhịp nghỉ thích ứng: nhanh ~150ms khi bình thường, tự giãn 500–1800ms khi web nguồn bắt đầu gắt 429
        await sleepInterruptible(adaptiveDelayMs + Math.floor(Math.random() * 180));
        if (job.cancelled) break;

        let ok = false;
        const MAX_ATTEMPTS = 4;
        for (let attempt = 0; attempt < MAX_ATTEMPTS && !ok && !job.cancelled; attempt++) {
          await waitSharedCooldown();
          if (job.cancelled) break;
          try {
            const safeChap = await isSafeExternalUrl(chap.href);
            if (!safeChap.safe) {
              throw new Error(`SSRF blocked: ${safeChap.reason}`);
            }
            const resChap = await axios.get(chap.href, {
              headers: buildHeaders(origin),
              responseType: "arraybuffer",
              timeout: 18000,
              maxRedirects: 3,
              signal: job.abortController.signal,
            });
            let chapHtml = decodeHtmlBuffer(resChap.data, String(resChap.headers?.["content-type"] || ""));

            if (isCloudflareBlocked(chapHtml) && consecutivePuppeteerFails < 3) {
              chapHtml = await PuppeteerService.getHtml(chap.href, undefined, customCookie, userAgent);
            }

            if (storyType === 1) {
              let imgs = extractMangaImages(chapHtml);
              if (imgs.length === 0 && consecutivePuppeteerFails < 3) {
                const pupHtml = await PuppeteerService.getHtml(chap.href, undefined, customCookie, userAgent);
                imgs = extractMangaImages(pupHtml);
                if (imgs.length === 0) consecutivePuppeteerFails++;
                else consecutivePuppeteerFails = 0;
              }
              if (imgs.length === 0) throw new Error("0 ảnh hợp lệ");

              const savedId = await commitCrawlChapter(prisma, run, idx + 1, chap.title, {images: imgs});
              importedImages.push(savedId);
              for (const u of new Set(imgs)) {
                imgUrlChapterFreq.set(u, (imgUrlChapterFreq.get(u) || 0) + 1);
              }
              ok = true;
            } else {
              const txt = extractNovelText(chapHtml);
              if (txt.length < 30) throw new Error("Nội dung chương trống");
              if (!firstChapterSampleText) firstChapterSampleText = txt.slice(0, 1500);
              await commitCrawlChapter(prisma, run, idx + 1, chap.title, {text: txt});
              ok = true;
            }
          } catch (err: any) {
            const status = err?.response?.status;
            const is429 = status === 429 || String(err?.message || "").includes("status code 429");
            const canRetry = is429 ? attempt < MAX_ATTEMPTS - 1 : attempt < 1;

            if (canRetry && !job.cancelled) {
              if (is429) {
                rateLimitHits = Math.min(rateLimitHits + 1, 6);
                const retryAfterRaw = Number(err?.response?.headers?.["retry-after"]);
                const backoffMs =
                  Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
                    ? Math.min(25_000, Math.max(3_000, retryAfterRaw * 1000))
                    : [4_000, 8_000, 15_000][Math.min(attempt, 2)] + Math.floor(Math.random() * 1000);
                sharedCooldownUntil = Math.max(sharedCooldownUntil, Date.now() + backoffMs);
                adaptiveDelayMs = Math.min(1800, Math.max(550, Math.round(adaptiveDelayMs * 1.8)));
                if (Date.now() - lastCooldownLogAt > 3500) {
                  lastCooldownLogAt = Date.now();
                  this.log(
                    job,
                    `⏳ Web nguồn giới hạn tốc độ (HTTP 429) — toàn bộ luồng giãn nhịp ${Math.round(backoffMs / 1000)}s rồi tự cào tiếp...`,
                    "WARN"
                  );
                }
              } else {
                await sleepInterruptible(1500);
              }
            } else {
              job.skippedChapters++;
              if (!Array.isArray(job.failedChapters)) job.failedChapters = [];
              if (!job.failedChapters.includes(idx + 1)) job.failedChapters.push(idx + 1);
              job.failedChapters.sort((a, b) => a - b);
              this.log(job, `⚠️ Bỏ qua chương ${idx + 1} (${chap.title}): ${String(err?.message || "").slice(0, 70)}`, "WARN");
              this.persistToDisk();
              break;
            }
          }
        }

        if (ok) {
          rateLimitHits = Math.max(0, rateLimitHits - 1);
          adaptiveDelayMs = Math.max(180, Math.round(adaptiveDelayMs * 0.92));
          job.doneChapters++;
          if (Array.isArray(job.failedChapters)) {
            job.failedChapters = job.failedChapters.filter((n) => n !== idx + 1);
          }
          if (job.doneChapters % 5 === 0 || job.doneChapters + job.skippedChapters === chapterLinks.length) {
            this.log(
              job,
              `📡 Tiến độ: ${job.doneChapters + job.skippedChapters}/${chapterLinks.length} (✅ ${job.doneChapters} xong | ⚠️ ${job.skippedChapters} bỏ qua)`,
              "INFO"
            );
          } else {
            this.persistToDisk();
          }
        }
      }
    };

    if (fallbackIndices.length > 0 && !job.cancelled) {
      // Khi có nhiều chương fallback (dễ dính 429 từ nguồn), giới hạn tối đa 3 worker song song thay vì bắn ồ ạt
      const fbConcurrency = Math.min(3, CHAPTER_CONCURRENCY, fallbackIndices.length);
      await Promise.all(Array.from({ length: fbConcurrency }, () => worker()));
    }

    // Hậu xử lý: Cross-Chapter Ad Deduplication (xóa mọi URL ảnh lặp giống hệt nhau ở >= 2 chương -> 100% là quảng cáo!)
    if (storyType === 1 && useFilterBanners && chapterLinks.length >= 3 && !job.cancelled) {
      const adUrls: string[] = [];
      for (const [u, freq] of imgUrlChapterFreq.entries()) {
        if (freq >= 2) adUrls.push(u);
      }
      if (adUrls.length > 0) {
        const deleted = await filterChapterBanners(prisma, importedImages, new Set(adUrls));
        if (deleted > 0) {
          this.log(job, `🧹 Đã lọc ${deleted} ảnh banner quảng cáo lặp lại.`, "SUCCESS");
        }
      }
    }

    // Hậu xử lý AI + cập nhật trạng thái COMPLETED/CANCELLED + revalidate
    if (!job.cancelled && job.doneChapters === job.totalChapters) await finishCrawl(prisma, run.runKey);
    await this.finalizeJob({
      job,
      story,
      title,
      storyType,
      firstChapterSampleText,
      useAiEnrich,
      requireApproval,
    });
  }
}

const globalForCrawl = globalThis as unknown as { __luminaCrawlManager?: CrawlJobManagerImpl };
export const CrawlJobManager = globalForCrawl.__luminaCrawlManager || new CrawlJobManagerImpl();
if (!globalForCrawl.__luminaCrawlManager) {
  globalForCrawl.__luminaCrawlManager = CrawlJobManager;
}
