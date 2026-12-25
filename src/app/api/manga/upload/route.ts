import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import crypto from "crypto";
import fs from "fs";
import path from "path";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const MAX_FILES_PER_REQUEST = 50;

function detectImageExt(buffer: Buffer): "jpg" | "png" | "webp" | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "png";
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để tải ảnh lên Studio" },
        { status: 401 }
      );
    }

    const rl = checkRateLimit(`upload:${(session.user as any).id}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Tải ảnh quá nhanh, vui lòng thử lại sau ${rl.retryAfterSec} giây` },
        { status: 429 }
      );
    }

    const formData = await req.formData();
    const files = formData.getAll("files") as File[];
    const singleFile = formData.get("file") as File | null;

    const filesToUpload: File[] = [];
    if (files && files.length > 0) {
      filesToUpload.push(...files);
    } else if (singleFile) {
      filesToUpload.push(singleFile);
    }

    if (filesToUpload.length === 0) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy file tải lên" },
        { status: 400 }
      );
    }

    if (filesToUpload.length > MAX_FILES_PER_REQUEST) {
      return NextResponse.json(
        { success: false, message: `Chỉ hỗ trợ tối đa ${MAX_FILES_PER_REQUEST} ảnh mỗi lần tải lên` },
        { status: 400 }
      );
    }

    const uploadDir = path.join(process.cwd(), "public", "uploads", "manga");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    // [V37-M23] Xác thực TOÀN BỘ file trước khi ghi đĩa để tránh để lại file rác nếu 1 file lỗi nửa chừng
    const validatedFiles: Array<{ buffer: Buffer; ext: "jpg" | "png" | "webp" }> = [];
    for (const file of filesToUpload) {
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { success: false, message: `Ảnh "${file.name}" vượt quá giới hạn 10MB` },
          { status: 413 }
        );
      }

      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);
      const validExt = detectImageExt(buffer);

      if (!validExt) {
        return NextResponse.json(
          {
            success: false,
            message: `File "${file.name}" không phải ảnh hợp lệ (chỉ chấp nhận JPG, PNG, WebP)`,
          },
          { status: 400 }
        );
      }
      validatedFiles.push({ buffer, ext: validExt });
    }

    const uploadedUrls: string[] = [];
    const writtenPaths: string[] = [];
    try {
      for (const item of validatedFiles) {
        const fileName = `page_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${item.ext}`;
        const filePath = path.join(uploadDir, fileName);
        await fs.promises.writeFile(filePath, item.buffer);
        writtenPaths.push(filePath);
        uploadedUrls.push(`/api/uploads/manga/${fileName}`);
      }
    } catch (writeErr) {
      await Promise.all(writtenPaths.map((p) => fs.promises.unlink(p).catch(() => {})));
      throw writeErr;
    }

    return NextResponse.json({
      success: true,
      urls: uploadedUrls,
      url: uploadedUrls[0],
    });
  } catch (error) {
    console.error("[API Upload Manga Image] Error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi lưu file tải lên" },
      { status: 500 }
    );
  }
}
