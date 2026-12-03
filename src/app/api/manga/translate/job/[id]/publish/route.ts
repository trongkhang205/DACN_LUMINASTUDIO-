import { NextRequest, NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { resolveSafePublicUploadPath } from "@/lib/url-security";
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
      i += 2 + buf.readUInt16BE(i + 2);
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

    // Chế độ 1: Xuất bản ảnh trực tiếp từ dataURL (giới hạn 10MB)
    if (imageDataUrl && imageDataUrl.startsWith("data:image/")) {
      const base64Data = imageDataUrl.split(",")[1] || "";
      const buffer = Buffer.from(base64Data, "base64");
      if (buffer.length > MAX_DATAURL_BYTES) {
        return NextResponse.json({ success: false, message: "Ảnh xuất bản vượt quá 10MB" }, { status: 413 });
      }
      const fileName = `pub_${jobId.replace(/[^a-zA-Z0-9_-]/g, "")}_p${pageIndex ?? 0}_${crypto.randomUUID().slice(0, 6)}.jpg`;
      fs.writeFileSync(path.join(uploadDir, fileName), buffer);
      const publicUrl = `/api/uploads/manga/published/${fileName}`;

      if (pageId) {
        await prisma.mangaPageResult
          .update({ where: { id: pageId }, data: { finalUrl: publicUrl, status: "COMPLETED" } })
          .catch(() => {});
      }

      return NextResponse.json({
        success: true,
        publishedUrl: publicUrl,
        chapterId: chapterId || null,
        message: "Đã xuất bản trang dịch thành công",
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

          const aiUrl = process.env.AI_SERVICE_URL || "http://localhost:8001";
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

    // Chế độ 3: Đánh dấu hoàn tất toàn bộ Job đã xuất bản
    const job = await prisma.mangaTranslationJob.findUnique({
      where: { id: jobId },
      include: { pageResults: { orderBy: { pageIndex: "asc" } } },
    });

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
  } catch (error: any) {
    console.error("[API Publish Manga Job] Error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Lỗi xuất bản chương dịch" },
      { status: 500 }
    );
  }
}
