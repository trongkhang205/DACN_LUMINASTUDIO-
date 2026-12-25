import { NextRequest, NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { resolveSafePublicUploadPath } from "@/lib/url-security";
import { recordChapterCachePages } from "@/lib/manga-chapter-cache";
import { MangaTranslationService } from "@/services/MangaTranslationService";
import crypto from "crypto";
import fs from "fs";
import path from "path";

const MAX_DATAURL_BYTES = 10 * 1024 * 1024; // 10MB

function getImageDimensions(buf: Buffer): { width: number; height: number } {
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
  // [V37-H17] Hỗ trợ phân giải kích thước WebP (VP8X / VP8 / VP8L)
  if (
    buf.length >= 30 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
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

/**
 * Xuất bản kết quả ảnh đã dịch từ Lumina Studio trực tiếp vào chương truyện (Yêu cầu quyền Manager/Admin).
 * Nếu người biên tập đã chỉnh sửa nội dung bóng thoại trong Studio, tự động re-typeset lên ảnh đã tẩy chữ!
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await adminGuard();
  if (denied) return denied;

  const { id: jobId } = await params;

  try {
    const body = await req.json().catch(() => ({}));
    const { pageId, imageDataUrl, pageIndex, chapterId, bubbles, inpaintedUrl } = body as {
      pageId?: string;
      imageDataUrl?: string;
      pageIndex?: number;
      chapterId?: string;
      bubbles?: any[];
      inpaintedUrl?: string;
    };

    const uploadDir = path.join(process.cwd(), "public", "uploads", "manga", "published");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    // [V37-H17] Tra đúng chapterId từ payload hoặc MangaTranslationService.getJob(jobId) thay vì cắt chuỗi job_draft_<8char>_<ts> sai!
    const resolveTargetChapterId = async (): Promise<string | null> => {
      if (chapterId && chapterId !== "comic_studio") return chapterId;
      const memJob = await MangaTranslationService.getJob(jobId).catch(() => null);
      if (memJob?.chapterId && memJob.chapterId !== "comic_studio") {
        return memJob.chapterId;
      }
      return null;
    };

    const ensurePublishedDbRecord = async (opts: {
      publicUrl?: string;
      pIdx: number;
      targetLang?: string;
    }) => {
      let dbJob = await prisma.mangaTranslationJob.findUnique({ where: { id: jobId } }).catch(() => null);
      const targetChapId = dbJob?.chapterId || (await resolveTargetChapterId());
      if (!dbJob && targetChapId) {
        const chap = await prisma.chapter.findUnique({
          where: { id: targetChapId },
          include: { images: { orderBy: { order: "asc" }, select: { url: true } } },
        });
        if (chap) {
          dbJob = await prisma.mangaTranslationJob.findFirst({
            where: { chapterId: chap.id },
            orderBy: { updatedAt: "desc" },
          });
          if (!dbJob) {
            dbJob = await prisma.mangaTranslationJob.create({
              data: {
                chapterId: chap.id,
                status: "COMPLETED",
                totalPages: Math.max(1, chap.images.length),
                donePages: Math.max(1, chap.images.length),
                sourceLang: "ja",
                targetLang: opts.targetLang || "vi",
              },
            });
          }
        }
      }

      if (dbJob && opts.publicUrl) {
        const existingPage = pageId
          ? await prisma.mangaPageResult.findUnique({ where: { id: pageId } }).catch(() => null)
          : await prisma.mangaPageResult.findFirst({
              where: { jobId: dbJob.id, pageIndex: opts.pIdx },
            }).catch(() => null);

        if (existingPage) {
          await prisma.mangaPageResult.update({
            where: { id: existingPage.id },
            data: {
              finalUrl: opts.publicUrl,
              ...(Array.isArray(bubbles) ? { bubblesData: JSON.stringify(bubbles) } : {}),
              status: "COMPLETED",
            },
          });
        } else {
          await prisma.mangaPageResult.create({
            data: {
              jobId: dbJob.id,
              pageIndex: opts.pIdx,
              originalUrl: inpaintedUrl || opts.publicUrl,
              inpaintedUrl: inpaintedUrl || null,
              finalUrl: opts.publicUrl,
              bubblesData: Array.isArray(bubbles) ? JSON.stringify(bubbles) : "[]",
              status: "COMPLETED",
            },
          });
        }
        await prisma.mangaTranslationJob.update({
          where: { id: dbJob.id },
          data: { status: "COMPLETED" },
        });
      }

      if (targetChapId && opts.publicUrl) {
        await recordChapterCachePages(targetChapId, opts.targetLang || dbJob?.targetLang || "vi", {
          [opts.pIdx]: opts.publicUrl,
        }).catch(() => {});
      }
      return dbJob;
    };

    // Chế độ 1: Xuất bản ảnh trực tiếp từ dataURL (giới hạn 10MB)
    if (imageDataUrl && imageDataUrl.startsWith("data:image/")) {
      const base64Data = imageDataUrl.split(",")[1] || "";
      const buffer = Buffer.from(base64Data, "base64");
      if (buffer.length > MAX_DATAURL_BYTES) {
        return NextResponse.json({ success: false, message: "Ảnh xuất bản vượt quá 10MB" }, { status: 413 });
      }
      const pIdx = typeof pageIndex === "number" && Number.isInteger(pageIndex) && pageIndex >= 0 ? pageIndex : 0;
      const fileName = `pub_${jobId.replace(/[^a-zA-Z0-9_-]/g, "")}_p${pIdx}_${crypto.randomUUID().slice(0, 6)}.jpg`;
      fs.writeFileSync(path.join(uploadDir, fileName), buffer);
      const publicUrl = `/api/uploads/manga/published/${fileName}`;

      const syncedJob = await ensurePublishedDbRecord({ publicUrl, pIdx });

      return NextResponse.json({
        success: true,
        publishedUrl: publicUrl,
        chapterId: syncedJob?.chapterId || chapterId || null,
        message: "Đã xuất bản trang dịch thành công và đồng bộ ra trang Đọc!",
      });
    }

    // Chế độ 2: Nếu có danh sách bóng thoại vừa sửa + inpaintedUrl cục bộ -> gọi Python /api/v1/typeset để in chữ mới lên ảnh!
    if (Array.isArray(bubbles) && bubbles.length > 0 && inpaintedUrl) {
      const localInpainted = resolveSafePublicUploadPath(inpaintedUrl);
      if (localInpainted && fs.existsSync(localInpainted)) {
        try {
          const buf = fs.readFileSync(localInpainted);
          const { width: imgW, height: imgH } = getImageDimensions(buf);
          const pixelBubbles = bubbles.map((b) => ({
            ...b,
            x: Math.round(((b.x || 0) / 100) * imgW),
            y: Math.round(((b.y || 0) / 100) * imgH),
            width: Math.round(((b.width || 10) / 100) * imgW),
            height: Math.round(((b.height || 10) / 100) * imgH),
          }));

          const form = new FormData();
          form.append("file", new Blob([new Uint8Array(buf)], { type: "image/jpeg" }), "inpainted.jpg");
          form.append("bubbles_json", JSON.stringify(pixelBubbles));

          const aiUrl = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8001").replace(
            "://localhost",
            "://127.0.0.1"
          );
          const resp = await fetch(`${aiUrl}/api/v1/typeset`, {
            method: "POST",
            headers: process.env.AI_SERVICE_SECRET
              ? { "X-Internal-API-Key": process.env.AI_SERVICE_SECRET }
              : undefined,
            body: form,
            signal: AbortSignal.timeout(30000),
          });
          if (resp.ok) {
            const data = await resp.json();
            const b64 = data.final_image_base64?.split(",")[1];
            if (b64) {
              const fileName = `pub_${jobId.replace(/[^a-zA-Z0-9_-]/g, "")}_p${pageIndex ?? 0}_${crypto.randomUUID().slice(0, 6)}.jpg`;
              fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(b64, "base64"));
              const publicUrl = `/api/uploads/manga/published/${fileName}`;
              if (pageId) {
                await prisma.mangaPageResult
                  .update({
                    where: { id: pageId },
                    data: {
                      finalUrl: publicUrl,
                      bubblesData: JSON.stringify(bubbles),
                      status: "COMPLETED",
                    },
                  })
                  .catch(() => {});
              }
            }
          }
        } catch (reErr) {
          console.warn("[Publish re-typeset skipped]:", (reErr as any)?.message);
        }
      }
    }

    // Chế độ 3: Đánh dấu hoàn tất toàn bộ Job đã xuất bản (hỗ trợ cả job_draft_* chưa lưu DB!)
    let job = await prisma.mangaTranslationJob.findUnique({
      where: { id: jobId },
      include: { pageResults: { orderBy: { pageIndex: "asc" } } },
    });

    if (!job) {
      const ensured = await ensurePublishedDbRecord({
        pIdx: typeof pageIndex === "number" ? pageIndex : 0,
      });
      if (ensured) {
        job = await prisma.mangaTranslationJob.findUnique({
          where: { id: ensured.id },
          include: { pageResults: { orderBy: { pageIndex: "asc" } } },
        });
      }
    }

    if (!job) {
      return NextResponse.json({ success: false, message: "Không tìm thấy Job dịch" }, { status: 404 });
    }

    await prisma.mangaTranslationJob.update({
      where: { id: job.id },
      data: { status: "COMPLETED", donePages: job.totalPages },
    });

    return NextResponse.json({
      success: true,
      chapterId: job.chapterId,
      pagesCount: job.pageResults.length,
      message: `Đã xuất bản ${job.pageResults.length} trang (kèm chỉnh sửa Studio) ra Reader!`,
    });
  } catch (error) {
    console.error("[API Publish Manga Job] Error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi xuất bản chương dịch" },
      { status: 500 }
    );
  }
}
