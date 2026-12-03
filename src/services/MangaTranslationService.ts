import { getActiveGeminiModels } from "@/lib/gemini-models";
import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { prisma } from "@/lib/prisma";
import { GoogleGenerativeAI } from "@google/generative-ai";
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

const genAI = new GoogleGenerativeAI(
  process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || ""
);

// Lưu trữ in-memory phòng khi Prisma client chưa tạo migration hoặc DB đang cập nhật
const memoryJobs = new Map<string, MangaTranslationJobData>();

export class MangaTranslationService {
  private static AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://localhost:8001";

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

    memoryJobs.set(jobId, jobData);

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

          const aiRes = await axios.post(`${this.AI_SERVICE_URL}/api/v1/pipeline/process-page`, formData, {
            headers: {
              "Content-Type": "multipart/form-data",
              ...(process.env.AI_SERVICE_SECRET ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET } : {}),
            },
            timeout: 90000,
          });

          if (aiRes.data && aiRes.data.status === "SUCCESS") {
            page.bubbles = aiRes.data.bubbles || [];
            page.inpaintedUrl = saveRenderedBase64(aiRes.data.inpainted_image_base64, "inpainted");
            page.finalUrl = saveRenderedBase64(aiRes.data.final_image_base64, "final") || page.originalUrl;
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
                  model: (page.bubbles[0] as any)?.provider || "gemini-3.5-flash-lite",
                  bubbleCount: page.bubbles.length,
                  latencyMs: aiRes.data.timings?.total_ms || Date.now() - pageStart,
                  status: "SUCCESS",
                },
              })
              .catch(() => {});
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

      const activeModels = await getActiveGeminiModels(process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "");
      const candidateModels = Array.from(new Set([
        process.env.GEMINI_MODEL,
        ...activeModels,
        "gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-3.5-flash-lite",
      ].filter(Boolean) as string[]));

      let result: any = null;
      for (const modelName of candidateModels) {
        try {
          const model = genAI.getGenerativeModel({ model: modelName });
          result = await model.generateContent([
            prompt,
            {
              inlineData: {
                data: base64Image,
                mimeType: "image/jpeg",
              },
            },
          ]);
          if (result) break;
        } catch (err: any) {
          console.warn(`[MangaTranslation] Model ${modelName} error, trying next:`, err.message);
        }
      }

      if (!result) throw new Error("Tất cả các model Gemini đều không khả dụng");

      const text = result.response.text();
      const cleanJson = text.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(cleanJson);

      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.warn("[MangaTranslationService] Gemini Vision failed, creating mock bubble:", e);
      return [
        {
          id: "b_sample_1",
          x: 20,
          y: 20,
          width: 30,
          height: 15,
          readingOrder: 1,
          originalText: "Sample text",
          translatedText: "Lời thoại mẫu (Hãy nhập chữ ở đây)",
        },
      ];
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

    memoryJobs.set(jobId, draftJob);
    memoryJobs.set(chapterId, draftJob);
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

    memoryJobs.set(chapterId, draftJob);
    memoryJobs.set(jobId, draftJob);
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
    // Tìm trong memory trước
    for (const job of memoryJobs.values()) {
      if (job.chapterId === chapterId) {
        return job;
      }
    }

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

