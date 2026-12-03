import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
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

    // Debug: log số trang và URL đầu tiên
    console.log(
      `[API Job ${id}] Job found: ${job.id}, pages=${job.totalPages}, storyId=${job.storyId}, firstUrl=${job.pageResults?.[0]?.originalUrl?.substring(0, 80)}`
    );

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
