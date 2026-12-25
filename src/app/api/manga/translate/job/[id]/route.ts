import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isSafeExternalUrl } from "@/lib/url-security";
import { adminGuard, verifyChapterAccess } from "@/lib/auth-utils";
import { MangaTranslationService } from "@/services/MangaTranslationService";
import { prisma } from "@/lib/prisma";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập" }, { status: 401 });
    }
    const { id } = await params;
    let job = await MangaTranslationService.getJob(id);

    // Nếu không tìm thấy bằng jobId, thử tìm bằng chapterId
    if (!job) {
      job = await MangaTranslationService.getLatestJobByChapter(id);
    }

    // [V34-B20] Kiểm tra quyền truy cập chương (chặn user thường xem ảnh truyện chưa duyệt!)
    const targetChapterId = job?.chapterId || id;
    if (targetChapterId && targetChapterId !== "comic_studio") {
      const access = await verifyChapterAccess(targetChapterId);
      if (!access.allowed) {
        return NextResponse.json(
          { success: false, message: access.message || "Không có quyền truy cập chương truyện này." },
          { status: access.reason === "NOT_FOUND" ? 404 : 403 }
        );
      }
    }

    // Nếu chưa có Job nào, tự động nạp ảnh của chương thành bản nháp
    if (!job) {
      job = await MangaTranslationService.getOrCreateChapterDraft(id);
    }

    if (!job) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy Job hoặc chương không có ảnh" },
        { status: 404 }
      );
    }

    // Luôn truy vấn storyId để hỗ trợ nút Quay lại trang đọc truyện (/read/[storyId]/[chapterId])
    if (!job.storyId) {
      try {
        const chapter = await prisma.chapter.findUnique({
          where: { id: job.chapterId || id },
          select: { storyId: true },
        });
        if (chapter?.storyId) {
          job.storyId = chapter.storyId;
        }
      } catch (err) {
        console.warn("[API Job] Không thể lấy storyId:", err);
      }
    }

    return NextResponse.json({
      success: true,
      job,
    });
  } catch (error) {
    console.error("[API Manga Translate Job] Error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi lấy thông tin Job" },
      { status: 500 }
    );
  }
}

/**
 * [V34-B20] POST /api/manga/translate/job/[id]
 * Đồng bộ danh sách ảnh quét từ Reader (/read) thành bản nháp Job cho Studio (diệt lỗi 405 Method Not Allowed!).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = await adminGuard();
    if (denied) return denied;
    const { id: chapterId } = await params;

    const access = await verifyChapterAccess(chapterId);
    if (!access.allowed) {
      return NextResponse.json(
        { success: false, message: access.message || "Không có quyền truy cập chương truyện này." },
        { status: access.reason === "NOT_FOUND" ? 404 : 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawImages = Array.isArray(body?.images) ? body.images : [];
    const safeImages: string[] = [];
    for (const item of rawImages.slice(0, 120)) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!trimmed || trimmed.includes("..")) continue;
      if (trimmed.startsWith("/uploads/") || trimmed.startsWith("/api/uploads/")) {
        safeImages.push(trimmed);
      } else if (await isSafeExternalUrl(trimmed)) {
        safeImages.push(trimmed);
      }
    }

    if (safeImages.length === 0) {
      return NextResponse.json({ success: false, message: "Thiếu danh sách ảnh chương." }, { status: 400 });
    }

    const storyId = typeof body?.storyId === "string" ? body.storyId : access.chapter?.storyId;
    const job = await MangaTranslationService.createDraftJobWithImages(chapterId, safeImages, storyId);
    return NextResponse.json({ success: true, job });
  } catch (error) {
    console.error("[API Manga Translate Job POST] Error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể khởi tạo bản nháp dịch chương." },
      { status: 500 }
    );
  }
}
