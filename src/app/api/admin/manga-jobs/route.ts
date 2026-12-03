import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    // Tự động thu hồi Zombie Jobs kẹt ở trạng thái PROCESSING quá 15 phút (ví dụ do restart server)
    const zombieCutoff = new Date(Date.now() - 15 * 60 * 1000);
    await prisma.mangaTranslationJob
      .updateMany({
        where: { status: "PROCESSING", updatedAt: { lt: zombieCutoff } },
        data: {
          status: "FAILED",
          errorMessage: "Tiến trình bị gián đoạn (timeout > 15 phút)",
        },
      })
      .catch(() => {});

    const jobs = await prisma.mangaTranslationJob.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        chapter: {
          select: {
            id: true,
            title: true,
            chapterNumber: true,
            story: { select: { id: true, title: true, coverImage: true } },
          },
        },
        pageResults: {
          select: { id: true, pageIndex: true, status: true, finalUrl: true },
          orderBy: { pageIndex: "asc" },
        },
      },
    });

    const logs = await prisma.aITranslationLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
    }).catch(() => []);

    const totalPagesTranslated = jobs.reduce((acc, j) => acc + (j.donePages || 0), 0);
    const avgLatencyMs =
      logs.length > 0
        ? Math.round(logs.reduce((acc, l) => acc + l.latencyMs, 0) / logs.length)
        : 0;

    return NextResponse.json({
      success: true,
      stats: {
        totalJobs: jobs.length,
        completedJobs: jobs.filter((j) => j.status === "COMPLETED").length,
        processingJobs: jobs.filter((j) => j.status === "PROCESSING").length,
        totalPagesTranslated,
        avgLatencyMs,
      },
      jobs,
    });
  } catch (error) {
    console.error("[Admin Manga Jobs] Error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi tải danh sách Job dịch Manga" },
      { status: 500 }
    );
  }
}
