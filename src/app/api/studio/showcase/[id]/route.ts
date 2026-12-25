import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * [V37-A02] GET /api/studio/showcase/[id]
 * Trả về TOÀN BỘ trang & danh sách chap (không bị cắt cứng `take: 4` như danh sách thẻ)
 * và tự động ẩn các chap còn ở trạng thái `DRAFT` đối với độc giả công khai!
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;

    const project = await prisma.studioProject.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, username: true, avatar: true } },
        sourceStory: { select: { id: true, title: true, coverImage: true } },
        characters: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            name: true,
            alias: true,
            role: true,
            avatarUrl: true,
            catchphrase: true,
            allowRemix: true,
          },
        },
        comicChapters: {
          orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }],
        },
        pages: {
          orderBy: { pageNumber: "asc" },
          select: {
            id: true,
            chapterId: true,
            chapterNumber: true,
            pageNumber: true,
            title: true,
            layoutTemplate: true,
            composedImageUrl: true,
            panelsJson: true,
            status: true,
          },
        },
        novelChapters: {
          orderBy: { chapterNumber: "asc" },
          select: {
            id: true,
            chapterNumber: true,
            title: true,
            summaryVi: true,
            content: true,
            wordCount: true,
            createdAt: true,
          },
        },
        likes: userId ? { where: { userId }, select: { id: true } } : false,
      },
    });

    if (!project) {
      return NextResponse.json({ success: false, message: "Không tìm thấy tác phẩm." }, { status: 404 });
    }
    const isOwner = Boolean(userId && project.userId === userId);
    if (!project.isPublic && !isOwner) {
      return NextResponse.json({ success: false, message: "Tác phẩm này đang ở chế độ riêng tư." }, { status: 403 });
    }

    const visibleChapters = isOwner
      ? project.comicChapters
      : project.comicChapters.filter((ch) => ch.status !== "DRAFT");
    const visibleChapterIds = new Set(visibleChapters.map((c) => c.id));
    const visiblePages = isOwner
      ? project.pages
      : project.pages.filter((pg) => !pg.chapterId || visibleChapterIds.has(pg.chapterId));

    return NextResponse.json({
      success: true,
      project: {
        ...project,
        comicChapters: visibleChapters,
        pages: visiblePages,
        isLiked: Array.isArray(project.likes) ? project.likes.length > 0 : false,
        likes: undefined,
      },
    });
  } catch (err) {
    console.error("[API Showcase Detail GET] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể tải chi tiết tác phẩm." }, { status: 500 });
  }
}
