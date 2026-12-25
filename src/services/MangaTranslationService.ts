import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { prisma } from "@/lib/prisma";
import { askGeminiMultimodal } from "@/lib/gemini";
import { isSafeExternalUrl } from "@/lib/url-security";
import { TextBubble, MangaTranslationJobData, MangaPageResultData } from "@/models/mangaStudio";

function saveRenderedBase64(dataUrl: string | undefined, prefix: string): string | null {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return null;
  const b64 = dataUrl.split(",")[1];
  if (!b64) return null;
  const dir = path.join(process.cwd(), "public", "uploads", "manga", "rendered");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fileName = `${prefix}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}.jpg`;
  fs.writeFileSync(path.join(dir, fileName), Buffer.from(b64, "base64"));
  return `/api/uploads/manga/rendered/${fileName}`;
}

// [V23-HybridGroqOllama] Đã chuyển sang askGeminiMultimodal (Gemini -> Groq Vision -> Ollama Local Vision)

// Lưu trữ in-memory (giới hạn tối đa 30 job gần nhất tránh phình RAM)
const memoryJobs = new Map<string, MangaTranslationJobData>();
const MAX_MEMORY_JOBS = 30;

function storeMemoryJob(key: string, job: MangaTranslationJobData) {
  if (memoryJobs.size >= MAX_MEMORY_JOBS && !memoryJobs.has(key)) {
    const oldestKey = memoryJobs.keys().next().value;
    if (oldestKey) memoryJobs.delete(oldestKey);
  }
  memoryJobs.set(key, job);
}

function getBufferImageDims(buf: Buffer): { width: number; height: number } {
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      return {
        width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
      };
    }
    if (chunk === "VP8 ") {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === "VP8L" && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return { width: 1000, height: 1400 };
}

export class MangaTranslationService {
  private static AI_SERVICE_URL = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001")
    .replace("://localhost:", "://127.0.0.1:")
    .replace(/\/+$/, "");

  /**
   * Kiểm tra AI Microservice có đang hoạt động hay không
   */
  static async checkAIServiceHealth(): Promise<boolean> {
    try {
      const res = await axios.get(`${this.AI_SERVICE_URL}/health`, { timeout: 1500 });
      return res.status === 200;
    } catch {
      return false;
    }
  }

  /**
   * Bắt đầu dịch toàn bộ các trang của 1 chapter truyện tranh
   */
  static async startChapterTranslation(
    chapterId: string,
    sourceLang: string = "ja",
    targetLang: string = "vi"
  ): Promise<MangaTranslationJobData> {
    // 1. Lấy thông tin chapter và danh sách ảnh
    let imageUrls: string[] = [];

    try {
      const chapter = await prisma.chapter.findUnique({
        where: { id: chapterId },
        include: { images: { orderBy: { order: "asc" } } },
      });

      if (chapter && chapter.images && chapter.images.length > 0) {
        imageUrls = chapter.images.map((img) => img.url);
      } else if (chapter?.contentOriginal) {
        // Fallback: nếu ảnh lưu dưới dạng JSON trong contentOriginal
        try {
          const parsed = JSON.parse(chapter.contentOriginal);
          if (Array.isArray(parsed)) {
            if (typeof parsed[0] === 'string') {
              imageUrls = parsed.filter((u) => typeof u === 'string' && u.startsWith('http'));
            } else if (typeof parsed[0] === 'object' && parsed[0] !== null) {
              imageUrls = parsed.map((o) => o?.url || o?.src || o?.imageUrl || '').filter((u) => u.startsWith('http'));
            }
          }
        } catch {
          // Trích xuất các link ảnh nếu có
          const matches = chapter.contentOriginal.match(/https?:\/\/[^\s"']+\.(?:jpg|jpeg|png|webp)/gi);
          if (matches) imageUrls = matches;
        }
      }
    } catch (e) {
      console.warn("[MangaTranslationService] DB query failed, checking fallback:", e);
    }

    if (imageUrls.length === 0) {
      throw new Error("Chương này không có ảnh truyện tranh nào để dịch.");
    }

    // 2. Khởi tạo Job
    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const pageResults: MangaPageResultData[] = imageUrls.map((url, idx) => ({
      id: `page_${jobId}_${idx}`,
      jobId,
      pageIndex: idx,
      originalUrl: url,
      inpaintedUrl: null,
      finalUrl: null,
      bubbles: [],
      status: "PENDING",
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const jobData: MangaTranslationJobData = {
      id: jobId,
      chapterId,
      status: "PROCESSING",
      totalPages: imageUrls.length,
      donePages: 0,
      sourceLang,
      targetLang,
      createdAt: new Date(),
      updatedAt: new Date(),
      pageResults,
    };

    storeMemoryJob(jobId, jobData);

    // Lưu vào SQL Server nếu bảng đã có
    try {
      await (prisma as any).mangaTranslationJob.create({
        data: {
          id: jobId,
          chapterId,
          status: "PROCESSING",
          totalPages: imageUrls.length,
          donePages: 0,
          sourceLang,
          targetLang,
          pageResults: {
            create: pageResults.map((p) => ({
              id: p.id,
              pageIndex: p.pageIndex,
              originalUrl: p.originalUrl,
              status: "PENDING",
            })),
          },
        },
      });
    } catch {
      // Ignored if table is not yet migrated
    }

    // 3. Kích hoạt xử lý ngầm từng trang (Background Async Worker)
    this.runJobBackground(jobId).catch((err) => {
      console.error(`[MangaTranslation] Background job ${jobId} error:`, err);
    });

    return jobData;
  }

  /**
   * Tải ảnh binary từ URL ngoài với header giả lập trình duyệt và Referer thích hợp
   */
  private static async downloadImageBuffer(imageUrl: string): Promise<Buffer> {
    const check = await isSafeExternalUrl(imageUrl);
    if (!check.safe) {
      throw new Error(check.reason || "URL hình ảnh bị chặn bởi kiểm tra SSRF");
    }
    const referers = [
      "https://www.google.com/",
      "https://truyenqqviet.com/",
      "https://www.nettruyenviet.com/",
      "https://www.nettruyen.com/",
    ];

    try {
      const origin = new URL(imageUrl).origin + "/";
      referers.unshift(origin);
    } catch {}

    let lastError: any = null;
    for (const ref of referers) {
      try {
        const resp = await axios.get(imageUrl, {
          responseType: "arraybuffer",
          timeout: 15000,
          maxRedirects: 0,
          maxContentLength: 15 * 1024 * 1024,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
            Referer: ref,
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          },
        });
        if (resp.status === 200 && resp.data) {
          return Buffer.from(resp.data);
        }
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error(`Không thể tải ảnh từ ${imageUrl}`);
  }

  /**
   * Xử lý ngầm từng trang trong Job (Từ điển truyện + Ngữ cảnh trang trước + Lưu ảnh đĩa + Telemetry Log)
   */
  private static async runJobBackground(jobId: string) {
    const job = memoryJobs.get(jobId);
    if (!job || !job.pageResults) return;

    const isAIServiceUp = await this.checkAIServiceHealth();

    let glossary: any[] = [];
    try {
      const ch = await prisma.chapter.findUnique({
        where: { id: job.chapterId },
        select: { storyId: true },
      });
      if (ch?.storyId) {
        job.storyId = ch.storyId;
        glossary = await prisma.storyGlossary.findMany({ where: { storyId: ch.storyId } });
      }
    } catch {}

    let prevContext = "";

    for (const page of job.pageResults) {
      page.status = "PROCESSING";
      const pageStart = Date.now();
      try {
        if (isAIServiceUp) {
          const imgBuffer = await this.downloadImageBuffer(page.originalUrl);
          const formData = new FormData();
          const blob = new Blob([new Uint8Array(imgBuffer)], { type: "image/jpeg" });
          formData.append("file", blob, `page_${page.pageIndex}.jpg`);
          formData.append("source_lang", job.sourceLang);
          formData.append("target_lang", job.targetLang);
          if (glossary.length > 0) {
            formData.append("glossary_json", JSON.stringify(glossary));
          }
          if (prevContext) {
            formData.append("prev_context", prevContext);
          }

          // [V37-H16] Dùng native fetch với FormData (tự sinh multipart boundary chuẩn, KHÔNG đặt tay Content-Type!)
          const aiResp = await fetch(`${this.AI_SERVICE_URL}/api/v1/pipeline/process-page`, {
            method: "POST",
            headers: process.env.AI_SERVICE_SECRET
              ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
              : undefined,
            body: formData,
            signal: AbortSignal.timeout(90000),
          });
          if (!aiResp.ok) {
            throw new Error(`AI service HTTP ${aiResp.status}`);
          }
          const aiPayload = await aiResp.json();

          if (aiPayload && aiPayload.status === "SUCCESS") {
            const { width: imgW, height: imgH } = getBufferImageDims(imgBuffer);
            const rawBubbles = Array.isArray(aiPayload.bubbles) ? aiPayload.bubbles : [];
            // [V37-H16] Chuyển tọa độ pixel sang % chuẩn hóa để khớp Studio Canvas
            page.bubbles = rawBubbles.map((b: any, idx: number) => {
              const isPixel = (b.width || 0) > 100 || (b.height || 0) > 100 || (b.x || 0) > 100 || (b.y || 0) > 100;
              return {
                ...b,
                id: b.id || `bubble_${idx + 1}`,
                x: isPixel ? Math.round(((b.x || 0) / Math.max(1, imgW)) * 1000) / 10 : Number(b.x || 0),
                y: isPixel ? Math.round(((b.y || 0) / Math.max(1, imgH)) * 1000) / 10 : Number(b.y || 0),
                width: isPixel ? Math.max(5, Math.round(((b.width || 100) / Math.max(1, imgW)) * 1000) / 10) : Number(b.width || 15),
                height: isPixel ? Math.max(4, Math.round(((b.height || 60) / Math.max(1, imgH)) * 1000) / 10) : Number(b.height || 10),
                readingOrder: b.readingOrder || idx + 1,
              };
            });
            page.inpaintedUrl = saveRenderedBase64(aiPayload.inpainted_image_base64, "inpainted");
            page.finalUrl = saveRenderedBase64(aiPayload.final_image_base64, "final") || page.originalUrl;
            page.status = "COMPLETED";

            const recentLines = (page.bubbles || [])
              .map((b: any) => b.translatedText)
              .filter(Boolean)
              .slice(-3);
            if (recentLines.length > 0) {
              prevContext = recentLines.join(" | ");
            }

            await prisma.aITranslationLog
              .create({
                data: {
                  jobId,
                  chapterId: job.chapterId,
                  provider: "python-ai-v2",
                  model: (page.bubbles[0] as any)?.provider || "lumina-local",
                  bubbleCount: page.bubbles.length,
                  latencyMs: aiPayload.timings?.total_ms || Date.now() - pageStart,
                  status: "SUCCESS",
                },
              })
              .catch(() => {});
          } else {
            throw new Error(aiPayload?.detail || "AI service returned non-success status");
          }
        } else {
          const detectedBubbles = await this.translatePageWithGemini(page.originalUrl, job.sourceLang, job.targetLang);
          page.bubbles = detectedBubbles;
          page.finalUrl = page.originalUrl;
          page.status = "COMPLETED";
        }
      } catch (err: any) {
        console.warn(`[MangaTranslation] Error processing page ${page.pageIndex}:`, err.message);
        page.status = "FAILED";
        await prisma.aITranslationLog
          .create({
            data: {
              jobId,
              chapterId: job.chapterId,
              provider: isAIServiceUp ? "python-ai-v2" : "gemini-fallback",
              model: "unknown",
              bubbleCount: 0,
              latencyMs: Date.now() - pageStart,
              status: "FAILED",
              errorMessage: String(err?.message || err).slice(0, 500),
            },
          })
          .catch(() => {});
      }

      job.donePages += 1;
      job.updatedAt = new Date();

      try {
        await (prisma as any).mangaPageResult.update({
          where: { id: page.id },
          data: {
            status: page.status,
            finalUrl: page.finalUrl,
            inpaintedUrl: page.inpaintedUrl,
            bubblesData: JSON.stringify(page.bubbles),
          },
        });
        await (prisma as any).mangaTranslationJob.update({
          where: { id: jobId },
          data: { donePages: job.donePages },
        });
      } catch {}
    }

    const completedCount = job.pageResults.filter((p) => p.status === "COMPLETED").length;
    job.status =
      completedCount === job.pageResults.length
        ? "COMPLETED"
        : completedCount > 0
        ? "PARTIAL"
        : "FAILED";
    job.updatedAt = new Date();

    try {
      await (prisma as any).mangaTranslationJob.update({
        where: { id: jobId },
        data: { status: job.status },
      });
    } catch {}
  }

  /**
   * Phân tích và dịch ảnh truyện tranh bằng Gemini Vision Multimodal
   */
  private static async translatePageWithGemini(
    imageUrl: string,
    sourceLang: string,
    targetLang: string
  ): Promise<TextBubble[]> {
    try {
      // Lấy binary ảnh với referer hợp lệ
      const imageBuffer = await this.downloadImageBuffer(imageUrl);
      const base64Image = imageBuffer.toString("base64");

      const prompt = `
Bạn là chuyên gia dịch thuật truyện tranh Manga/Manhwa.
Hãy phân tích hình ảnh trang truyện này:
1. Phát hiện tất cả các bong bóng thoại (Speech Bubbles).
2. Trích xuất văn bản gốc bên trong bóng thoại (ngôn ngữ: ${sourceLang}).
3. Dịch văn bản đó sang ${targetLang} (Tiếng Việt) một cách tự nhiên, cảm xúc, chuẩn văn phong truyện tranh.
4. Ước tính tọa độ phần trăm của bóng thoại trên ảnh (x, y, width, height tính theo % từ 0 đến 100).
5. Sắp xếp thứ tự đọc hợp lý (Manga: phải sang trái, trên xuống dưới).

Trả về DUY NHẤT một mảng JSON (không có markdown):
[
  {
    "id": "b1",
    "x": 65,
    "y": 12,
    "width": 25,
    "height": 18,
    "readingOrder": 1,
    "originalText": "...",
    "translatedText": "..."
  }
]
`;

      const text = await askGeminiMultimodal(
        prompt,
        [{ mimeType: "image/jpeg", data: base64Image }],
        { temperature: 0.15, maxOutputTokens: 2048 }
      );
      const cleanJson = text.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(cleanJson);

      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.warn("[MangaTranslationService] Vision fallback failed:", e);
      throw new Error("Không thể nhận diện và dịch bóng thoại từ ảnh lúc này.");
    }
  }

  /**
   * Tạo job nháp (Draft) từ danh sách ảnh có sẵn của chương nếu chưa từng dịch
   */
  static async getOrCreateChapterDraft(chapterId: string): Promise<MangaTranslationJobData | null> {
    let imageUrls: string[] = [];

    try {
      const chapter = await prisma.chapter.findUnique({
        where: { id: chapterId },
        include: { images: { orderBy: { order: "asc" } } },
      });

      console.log(`[MangaStudio] Chapter ${chapterId}: images=${chapter?.images?.length}, hasContent=${!!chapter?.contentOriginal}`);

      if (chapter && chapter.images && chapter.images.length > 0) {
        imageUrls = chapter.images.map((img) => img.url);
        console.log(`[MangaStudio] Got ${imageUrls.length} images from ChapterImage table`);
      } else if (chapter?.contentOriginal) {
        const content = chapter.contentOriginal;
        try {
          const parsed = JSON.parse(content);
          if (Array.isArray(parsed)) {
            // Array of strings: ["url1", "url2"]
            if (typeof parsed[0] === "string") {
              imageUrls = parsed.filter((u: any) => typeof u === "string" && u.startsWith("http"));
            }
            // Array of objects: [{url: "..."}, ...] or [{src: "..."}]
            else if (typeof parsed[0] === "object") {
              imageUrls = parsed
                .map((o: any) => o?.url || o?.src || o?.imageUrl || "")
                .filter((u: string) => u.startsWith("http"));
            }
          }
        } catch {
          // Not JSON — try extracting image URLs from HTML or plain text
          // Match <img src="..."> or bare URLs
          const srcMatches = content.match(/src=["']?(https?:\/\/[^"'\s>]+\.(?:jpg|jpeg|png|webp|gif|avif)[^"'\s>]*)/gi);
          if (srcMatches) {
            imageUrls = srcMatches.map((m: string) => m.replace(/^src=["']?/i, ""));
          } else {
            const urlMatches = content.match(/https?:\/\/[^\s"'<>]+\.(?:jpg|jpeg|png|webp|gif|avif)(?:\?[^\s"'<>]*)?/gi);
            if (urlMatches) imageUrls = urlMatches;
          }
        }
        console.log(`[MangaStudio] Extracted ${imageUrls.length} images from contentOriginal`);
      }
    } catch (e) {
      console.warn("[MangaTranslationService] Query chapter for draft failed:", e);
    }

    if (imageUrls.length === 0) return null;

    const jobId = `job_draft_${chapterId.substring(0, 8)}_${Date.now()}`;
    const pageResults: MangaPageResultData[] = imageUrls.map((url, idx) => ({
      id: `page_${jobId}_${idx}`,
      jobId,
      pageIndex: idx,
      originalUrl: url,
      inpaintedUrl: null,
      finalUrl: null,
      bubbles: [],
      status: "PENDING",
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const draftJob: MangaTranslationJobData = {
      id: jobId,
      chapterId,
      status: "PENDING",
      totalPages: imageUrls.length,
      donePages: 0,
      sourceLang: "ja",
      targetLang: "vi",
      createdAt: new Date(),
      updatedAt: new Date(),
      pageResults,
    };

    storeMemoryJob(jobId, draftJob);
    storeMemoryJob(chapterId, draftJob);
    return draftJob;
  }

  /**
   * Tạo draft job từ danh sách ảnh đã quét (quét từ trang đọc truyện /read/)
   */
  static createDraftJobWithImages(
    chapterId: string,
    imageUrls: string[],
    storyId?: string
  ): MangaTranslationJobData {
    const jobId = `job_draft_${chapterId.substring(0, 8)}_${Date.now()}`;
    const pageResults: MangaPageResultData[] = imageUrls.map((url, idx) => ({
      id: `page_${jobId}_${idx}`,
      jobId,
      pageIndex: idx,
      originalUrl: url,
      inpaintedUrl: null,
      finalUrl: null,
      bubbles: [],
      status: "PENDING",
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const draftJob: MangaTranslationJobData = {
      id: jobId,
      chapterId,
      storyId,
      status: "PENDING",
      totalPages: imageUrls.length,
      donePages: 0,
      sourceLang: "ja",
      targetLang: "vi",
      createdAt: new Date(),
      updatedAt: new Date(),
      pageResults,
    };

    storeMemoryJob(chapterId, draftJob);
    storeMemoryJob(jobId, draftJob);
    return draftJob;
  }

  /**
   * Lấy thông tin Job hiện tại
   */
  static async getJob(jobId: string): Promise<MangaTranslationJobData | null> {
    if (memoryJobs.has(jobId)) {
      return memoryJobs.get(jobId)!;
    }

    try {
      const dbJob = await (prisma as any).mangaTranslationJob.findUnique({
        where: { id: jobId },
        include: { pageResults: { orderBy: { pageIndex: "asc" } } },
      });

      if (dbJob) {
        return {
          id: dbJob.id,
          chapterId: dbJob.chapterId,
          status: dbJob.status,
          totalPages: dbJob.totalPages,
          donePages: dbJob.donePages,
          sourceLang: dbJob.sourceLang,
          targetLang: dbJob.targetLang,
          errorMessage: dbJob.errorMessage,
          createdAt: dbJob.createdAt,
          updatedAt: dbJob.updatedAt,
          pageResults: dbJob.pageResults.map((p: any) => ({
            id: p.id,
            jobId: p.jobId,
            pageIndex: p.pageIndex,
            originalUrl: p.originalUrl,
            inpaintedUrl: p.inpaintedUrl,
            finalUrl: p.finalUrl,
            bubbles: p.bubblesData ? JSON.parse(p.bubblesData) : [],
            status: p.status,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
          })),
        };
      }
    } catch {
      // Ignored
    }

    return null;
  }

  /**
   * Cập nhật bong bóng thoại từ Web Studio Canvas
   */
  static async updatePageBubbles(jobId: string, pageId: string, bubbles: TextBubble[]): Promise<boolean> {
    const job = memoryJobs.get(jobId);
    if (job && job.pageResults) {
      const page = job.pageResults.find((p) => p.id === pageId);
      if (page) {
        page.bubbles = bubbles;
        page.updatedAt = new Date();
      }
    }

    try {
      await (prisma as any).mangaPageResult.update({
        where: { id: pageId },
        data: {
          bubblesData: JSON.stringify(bubbles),
          updatedAt: new Date(),
        },
      });
      return true;
    } catch {
      return !!job;
    }
  }

  /**
   * Tìm job mới nhất theo Chapter ID
   */
  static async getLatestJobByChapter(chapterId: string): Promise<MangaTranslationJobData | null> {
    // [V37-H16] Chọn job MỚI NHẤT theo updatedAt/createdAt thay vì phần tử đầu tiên (cũ nhất) trong memoryJobs!
    let latestMem: MangaTranslationJobData | null = null;
    for (const job of memoryJobs.values()) {
      if (job.chapterId === chapterId) {
        const curTs = new Date(job.updatedAt || job.createdAt || 0).getTime();
        const bestTs = latestMem ? new Date(latestMem.updatedAt || latestMem.createdAt || 0).getTime() : -1;
        if (!latestMem || curTs >= bestTs) {
          latestMem = job;
        }
      }
    }
    if (latestMem) return latestMem;

    try {
      const dbJob = await (prisma as any).mangaTranslationJob.findFirst({
        where: { chapterId },
        orderBy: { createdAt: "desc" },
        include: { pageResults: { orderBy: { pageIndex: "asc" } } },
      });

      if (dbJob) {
        return {
          id: dbJob.id,
          chapterId: dbJob.chapterId,
          status: dbJob.status,
          totalPages: dbJob.totalPages,
          donePages: dbJob.donePages,
          sourceLang: dbJob.sourceLang,
          targetLang: dbJob.targetLang,
          pageResults: dbJob.pageResults.map((p: any) => ({
            id: p.id,
            jobId: p.jobId,
            pageIndex: p.pageIndex,
            originalUrl: p.originalUrl,
            inpaintedUrl: p.inpaintedUrl,
            finalUrl: p.finalUrl,
            bubbles: p.bubblesData ? JSON.parse(p.bubblesData) : [],
            status: p.status,
          })),
        };
      }
    } catch {
      // Ignored
    }

    return null;
  }
}

