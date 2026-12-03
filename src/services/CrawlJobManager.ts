import crypto from "crypto";
import axios from "axios";
import * as cheerio from "cheerio";
import https from "https";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { PuppeteerService } from "@/services/PuppeteerService";

export interface CrawlLogEntry {
  time: string;
  message: string;
  type: "INFO" | "SUCCESS" | "WARN" | "ERROR" | "AI";
}

export interface CrawlJobInput {
  url: string;
  rebuild?: boolean;
  customCookie?: string;
  storyType?: number; // 0 = novel, 1 = manga
  customChapterSelector?: string;
  customContentSelector?: string;
  requireApproval?: boolean;
  userAgent?: string;
}

export interface CrawlJobState {
  id: string;
  url: string;
  title: string;
  storyId: string | null;
  storyType: number;
  requireApproval: boolean;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  totalChapters: number;
  doneChapters: number;
  skippedChapters: number;
  createdAt: number;
  updatedAt: number;
  logs: CrawlLogEntry[];
  errorMessage?: string;
}

interface InternalJob extends CrawlJobState {
  input: CrawlJobInput;
  cancelled: boolean;
}

const MAX_CONCURRENT_STORIES = 2;
const CHAPTER_CONCURRENCY = 4;
const MAX_LOGS_PER_JOB = 120;
const insecureHttpsAgent = new https.Agent({ rejectUnauthorized: false });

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

  enqueue(input: CrawlJobInput): CrawlJobState {
    const id = `crawl_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
    const job: InternalJob = {
      id,
      url: input.url.trim(),
      title: input.url.trim(),
      storyId: null,
      storyType: input.storyType ?? 0,
      requireApproval: Boolean(input.requireApproval),
      status: "QUEUED",
      totalChapters: 0,
      doneChapters: 0,
      skippedChapters: 0,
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
    this.pump();
    return this.toPublic(job);
  }

  list(): CrawlJobState[] {
    return Array.from(this.jobs.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((j) => this.toPublic(j));
  }

  get(id: string): CrawlJobState | null {
    const j = this.jobs.get(id);
    return j ? this.toPublic(j) : null;
  }

  cancel(id: string): boolean {
    const j = this.jobs.get(id);
    if (!j) return false;
    j.cancelled = true;
    if (j.status === "QUEUED") {
      this.queue = this.queue.filter((qid) => qid !== id);
      j.status = "CANCELLED";
      this.log(j, "🛑 Đã hủy tác vụ khi đang chờ trong hàng đợi.", "WARN");
      return true;
    }
    if (j.status === "RUNNING") {
      this.log(j, "🛑 Đã nhận lệnh hủy, đang dừng an toàn các luồng cào...", "WARN");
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
    const { input: _i, cancelled: _c, ...pub } = j;
    return { ...pub, logs: [...j.logs] };
  }

  private log(job: InternalJob, message: string, type: CrawlLogEntry["type"] = "INFO") {
    job.logs.push({ time: nowTimeStr(), message, type });
    if (job.logs.length > MAX_LOGS_PER_JOB) {
      job.logs.splice(0, job.logs.length - MAX_LOGS_PER_JOB);
    }
    job.updatedAt = Date.now();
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

  private async runJob(job: InternalJob) {
    const {
      rebuild = false,
      customCookie = "",
      storyType = 0,
      customChapterSelector = "",
      customContentSelector = "",
      requireApproval = false,
      userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    } = job.input;

    const url = job.url;
    this.log(job, `🚀 Bắt đầu cào nền đa luồng (${CHAPTER_CONCURRENCY} luồng/bộ): ${url}`, "AI");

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
    let html = "";
    try {
      const res = await axios.get(url, {
        headers: buildHeaders(origin),
        timeout: 20000,
        responseType: "arraybuffer",
        maxRedirects: 5,
        httpsAgent: insecureHttpsAgent,
      });
      html = new TextDecoder("utf-8").decode(res.data);
    } catch {
      html = "";
    }

    if (!html || isCloudflareBlocked(html)) {
      this.log(job, "🛡️ Trang nguồn dùng Cloudflare/JS, đang gọi Puppeteer Shared Pool...", "WARN");
      html = await PuppeteerService.getHtml(url, undefined, customCookie, userAgent);
    }

    if (!html || isCloudflareBlocked(html)) {
      throw new Error("Không thể tải trang truyện gốc (Cloudflare chặn hoặc link lỗi).");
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
    const rawCover =
      $('meta[property="og:image"]').attr("content") ||
      $(".detail-info img, .book_avatar img, .thumbnail img, .cover img").first().attr("src") ||
      "";
    const coverImage = rawCover
      ? rawCover.startsWith("http")
        ? rawCover
        : new URL(rawCover, origin).href
      : "https://images.unsplash.com/photo-1543002588-bfa74002ed7e?w=300";

    job.title = title;
    this.log(job, `📖 Nhận diện truyện: "${title}" — Tác giả: ${author}`, "SUCCESS");

    // Tạo hoặc cập nhật Story
    let story = await prisma.story.findFirst({
      where: { OR: [{ sourceUrl: url }, { title }] },
    });

    if (story) {
      story = await prisma.story.update({
        where: { id: story.id },
        data: {
          title,
          author,
          description,
          coverImage,
          sourceUrl: url,
          type: storyType,
          ...(requireApproval ? { isApproved: false } : {}),
        },
      });
    } else {
      story = await prisma.story.create({
        data: {
          title,
          author,
          description,
          coverImage,
          sourceUrl: url,
          status: 0,
          type: storyType,
          isApproved: !requireApproval,
        },
      });
    }
    job.storyId = story.id;

    // Thu thập danh sách chương
    let chapterLinks: { title: string; href: string }[] = [];
    const listSelectors = customChapterSelector
      ? [customChapterSelector]
      : [
          "#nt_listchapter ul li a",
          ".list-chapter ul li a",
          ".works-chapter-list a",
          ".list_chapter a",
          ".chapter-list a",
          "#chapter-list a",
          "ul.main.version-chap li a",
          ".l-chapters a",
        ];

    for (const sel of listSelectors) {
      const els = $(sel).toArray();
      if (els.length > 0) {
        for (const el of els) {
          const href = $(el).attr("href") || "";
          const text = $(el).text().trim().replace(/\s+/g, " ");
          if (!href || href.includes("javascript:")) continue;
          try {
            const abs = new URL(href, origin).href;
            chapterLinks.push({ title: text || abs, href: abs });
          } catch {}
        }
        if (chapterLinks.length > 2) break;
      }
    }

    if (chapterLinks.length === 0) {
      const storyPath = new URL(url).pathname.replace(/\/$/, "");
      $("a[href]").each((_, el) => {
        const href = $(el).attr("href") || "";
        const text = $(el).text().trim().replace(/\s+/g, " ");
        if (!href || href.includes("javascript:")) return;
        if (
          /\/(chuong|chapter|chap|c)-?\d+/i.test(href) ||
          (storyPath && href.includes(storyPath + "/"))
        ) {
          try {
            chapterLinks.push({ title: text || href, href: new URL(href, origin).href });
          } catch {}
        }
      });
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

    if (chapterLinks.length === 0) {
      throw new Error("Không tìm thấy danh sách chương nào trên trang nguồn.");
    }

    if (rebuild) {
      await prisma.chapter.deleteMany({ where: { storyId: story.id } });
      this.log(job, "🧹 Đã dọn chương cũ (Chế độ Ghi đè/Tái nạp).", "WARN");
    }

    job.totalChapters = chapterLinks.length;
    this.log(job, `📋 Tìm thấy ${chapterLinks.length} chương. Bắt đầu tải song song ${CHAPTER_CONCURRENCY} luồng...`, "INFO");

    // Theo dõi tần suất URL ảnh xuyên chương để tự phát hiện & lọc sạch ảnh quảng cáo (vd Shopee banner)
    const imgUrlChapterFreq = new Map<string, number>();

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

    // Worker Pool song song 4 luồng
    let cursor = 0;
    const worker = async () => {
      while (!job.cancelled) {
        const idx = cursor++;
        if (idx >= chapterLinks.length) break;
        const chap = chapterLinks[idx];

        // Nhịp nghỉ ngắn thích ứng 250-550ms để vừa nhanh gấp 6x vừa tránh spam WAF
        await new Promise((r) => setTimeout(r, 250 + Math.floor(Math.random() * 300)));
        if (job.cancelled) break;

        let ok = false;
        for (let attempt = 0; attempt < 2 && !ok && !job.cancelled; attempt++) {
          try {
            const resChap = await axios.get(chap.href, {
              headers: buildHeaders(origin),
              responseType: "arraybuffer",
              timeout: 18000,
              maxRedirects: 5,
              httpsAgent: insecureHttpsAgent,
            });
            let chapHtml = new TextDecoder("utf-8").decode(resChap.data);

            if (isCloudflareBlocked(chapHtml)) {
              chapHtml = await PuppeteerService.getHtml(chap.href, undefined, customCookie, userAgent);
            }

            if (storyType === 1) {
              let imgs = extractMangaImages(chapHtml);
              if (imgs.length === 0) {
                const pupHtml = await PuppeteerService.getHtml(chap.href, undefined, customCookie, userAgent);
                imgs = extractMangaImages(pupHtml);
              }
              if (imgs.length === 0) throw new Error("0 ảnh hợp lệ");

              const uniqueInChap = new Set(imgs);
              for (const u of uniqueInChap) {
                imgUrlChapterFreq.set(u, (imgUrlChapterFreq.get(u) || 0) + 1);
              }

              const saved = await prisma.chapter.upsert({
                where: { storyId_chapterNumber: { storyId: story!.id, chapterNumber: idx + 1 } },
                update: { title: chap.title },
                create: { storyId: story!.id, chapterNumber: idx + 1, title: chap.title, contentOriginal: "" },
              });
              await prisma.chapterImage.deleteMany({ where: { chapterId: saved.id } });
              await prisma.chapterImage.createMany({
                data: imgs.map((u, order) => ({ chapterId: saved.id, url: u, order })),
              });
              ok = true;
            } else {
              const txt = extractNovelText(chapHtml);
              if (txt.length < 30) throw new Error("Nội dung chương trống");
              await prisma.chapter.upsert({
                where: { storyId_chapterNumber: { storyId: story!.id, chapterNumber: idx + 1 } },
                update: { title: chap.title, contentOriginal: txt },
                create: { storyId: story!.id, chapterNumber: idx + 1, title: chap.title, contentOriginal: txt },
              });
              ok = true;
            }
          } catch (err: any) {
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 2000));
            } else {
              job.skippedChapters++;
              this.log(job, `⚠️ Bỏ qua chương ${idx + 1} (${chap.title}): ${String(err?.message || "").slice(0, 70)}`, "WARN");
            }
          }
        }

        if (ok) {
          job.doneChapters++;
          if (job.doneChapters % 5 === 0 || job.doneChapters + job.skippedChapters === chapterLinks.length) {
            this.log(
              job,
              `📡 Tiến độ: ${job.doneChapters + job.skippedChapters}/${chapterLinks.length} (✅ ${job.doneChapters} xong | ⚠️ ${job.skippedChapters} bỏ qua)`,
              "INFO"
            );
          }
        }
      }
    };

    await Promise.all(Array.from({ length: CHAPTER_CONCURRENCY }, () => worker()));

    // Hậu xử lý: Cross-Chapter Ad Deduplication (xóa mọi URL ảnh lặp giống hệt nhau ở >= 3 chương -> 100% là quảng cáo!)
    if (storyType === 1 && chapterLinks.length >= 4 && !job.cancelled) {
      const adUrls: string[] = [];
      for (const [u, freq] of imgUrlChapterFreq.entries()) {
        if (freq >= 3) adUrls.push(u);
      }
      if (adUrls.length > 0) {
        const del = await prisma.chapterImage.deleteMany({
          where: {
            url: { in: adUrls },
            chapter: { storyId: story.id },
          },
        });
        if (del.count > 0) {
          this.log(job, `🧹 Đã tự động lọc sạch ${del.count} ảnh banner quảng cáo lặp lại (${adUrls.length} mẫu).`, "SUCCESS");
        }
      }
    }

    if (job.cancelled) {
      job.status = "CANCELLED";
      this.log(job, `🛑 Đã dừng cào "${title}" (đã lưu ${job.doneChapters}/${job.totalChapters} chương).`, "WARN");
    } else {
      job.status = "COMPLETED";
      const statusMsg = requireApproval
        ? `✅ Hoàn tất "${title}" (${job.doneChapters}/${job.totalChapters} chương) — Đã đưa vào mục Duyệt truyện!`
        : `✅ Hoàn tất & công khai "${title}" (${job.doneChapters}/${job.totalChapters} chương)!`;
      this.log(job, statusMsg, "SUCCESS");
    }

    try {
      revalidatePath("/");
      revalidatePath("/admin/novels");
      revalidatePath(`/novel/${story.id}`);
    } catch {}
  }
}

const globalForCrawl = globalThis as unknown as { __luminaCrawlManager?: CrawlJobManagerImpl };
export const CrawlJobManager = globalForCrawl.__luminaCrawlManager || new CrawlJobManagerImpl();
if (!globalForCrawl.__luminaCrawlManager) {
  globalForCrawl.__luminaCrawlManager = CrawlJobManager;
}
