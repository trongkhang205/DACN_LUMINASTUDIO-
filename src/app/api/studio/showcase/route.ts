import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const storyId = searchParams.get("storyId");
    const artStyle = searchParams.get("artStyle");
    const workType = searchParams.get("workType");
    const q = (searchParams.get("q") || "").trim();
    const sort = searchParams.get("sort") || "popular";

    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;

    const projects = await prisma.studioProject.findMany({
      where: {
        isPublic: true,
        ...(storyId ? { sourceStoryId: storyId } : {}),
        ...(artStyle && artStyle !== "all" ? { artStyle } : {}),
        ...(workType && workType !== "all" ? { workType } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { description: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy:
        sort === "latest"
          ? [{ updatedAt: "desc" }]
          : [{ likesCount: "desc" }, { updatedAt: "desc" }],
      take: 48,
      include: {
        user: { select: { id: true, username: true, avatar: true } },
        sourceStory: { select: { id: true, title: true, coverImage: true } },
        comicChapters: {
          where: { status: { not: "DRAFT" } },
          orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            chapterNumber: true,
            chapterKind: true,
            arcTitle: true,
            readingMode: true,
            title: true,
            thumbnailUrl: true,
            status: true,
          },
        },
        _count: {
          select: { pages: true, comicChapters: true, novelChapters: true, characters: true },
        },
        characters: {
          orderBy: { createdAt: "desc" },
          take: 6,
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
        pages: {
          orderBy: { pageNumber: "asc" },
          take: 4,
          select: {
            id: true,
            pageNumber: true,
            title: true,
            layoutTemplate: true,
            composedImageUrl: true,
            panelsJson: true,
          },
        },
        novelChapters: {
          orderBy: { chapterNumber: "asc" },
          take: 3,
          select: {
            id: true,
            chapterNumber: true,
            title: true,
            summaryVi: true,
            content: true,
            wordCount: true,
          },
        },
        likes: userId ? { where: { userId }, select: { id: true } } : false,
      },
    });

    const formatted = projects.map((p) => ({
      ...p,
      isLiked: Array.isArray(p.likes) ? p.likes.length > 0 : false,
      likes: undefined,
    }));

    return NextResponse.json({ success: true, projects: formatted });
  } catch (err) {
    console.error("[API Studio Showcase GET] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể tải Góc Sáng Tạo cộng đồng." },
      { status: 500 }
    );
  }
}
