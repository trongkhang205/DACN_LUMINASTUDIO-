import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { resolveSafePublicUploadPath } from "@/lib/url-security";

export const dynamic = "force-dynamic";

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
};

/**
 * Phục vụ mọi tệp sinh động lúc chạy (runtime) trong `public/uploads/**`.
 * Next.js Production (`next start`) chỉ phục vụ file tồn tại từ lúc build trong `public/`,
 * nên route này đảm bảo 100% ảnh Manga dịch, ảnh Upload và Avatar mới luôn trả `200 OK`.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await params;
  if (!Array.isArray(segments) || segments.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const publicUrl = "/uploads/" + segments.join("/");
  const absPath = resolveSafePublicUploadPath(publicUrl);
  if (!absPath || !fs.existsSync(absPath)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) {
      return NextResponse.json({ error: "Not a file" }, { status: 404 });
    }
    const ext = path.extname(absPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext];
    if (!contentType) {
      return NextResponse.json({ error: "Unsupported media type" }, { status: 403 });
    }

    // ═══ [V18-Fix2] Dùng ETag + must-revalidate thay cho immutable 1 năm -> ảnh dịch lại luôn hiện ngay không bị Chrome ôm ảnh cũ! ═══
    const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    const ifNoneMatch = req.headers.get("if-none-match");
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "public, max-age=0, must-revalidate",
        },
      });
    }

    const buf = fs.readFileSync(absPath);
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buf.byteLength),
        ETag: etag,
        "Cache-Control": "public, max-age=0, must-revalidate",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Failed to read file" }, { status: 500 });
  }
}
