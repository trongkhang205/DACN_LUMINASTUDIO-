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

    const rows = await prisma.mangaTranslationJob.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        pageResults: {
          select: { id: true, pageIndex: true, status: true, finalUrl: true },
          orderBy: { pageIndex: "asc" },
        },
      },
    });

    // Older databases may retain jobs after their parent chapter disappears.
    // A required Prisma include would reject the entire batch in that case.
    const chapters = await prisma.chapter.findMany({
      where: { id: { in: [...new Set(rows.map(row => row.chapterId))] } },
      select: { id: true, title: true, chapterNumber: true, storyId: true },
    });
    const stories = await prisma.story.findMany({
      where: { id: { in: [...new Set(chapters.map(chapter => chapter.storyId))] } },
      select: { id: true, title: true, coverImage: true },
    });
    const byStory = new Map(stories.map(story => [story.id, story]));
    const byChapter = new Map(chapters.map(({ storyId, ...chapter }) => [
      chapter.id, { ...chapter, story: byStory.get(storyId) ?? null },
    ]));
    const jobs = rows.map(row => ({ ...row, chapter: byChapter.get(row.chapterId) ?? null }));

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
