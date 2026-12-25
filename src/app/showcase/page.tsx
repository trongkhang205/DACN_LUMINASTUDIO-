import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { StudioShowcaseView, ShowcaseProject } from "@/views/StudioShowcaseView";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Góc Sáng Tạo Cộng Đồng (Truyện Tranh, Truyện Chữ AI & Nhân Vật) | LuminaNovel",
  description:
    "Khám phá Truyện Tranh chuyển thể, Truyện Tranh tự sáng tác, Truyện Chữ AI và Bộ Nhân Vật do cộng đồng độc giả LuminaNovel kiến tạo.",
};

export default async function ShowcasePage() {
  let initialProjects: ShowcaseProject[] = [];
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    const rows = await prisma.studioProject.findMany({
      where: { isPublic: true },
      orderBy: [{ likesCount: "desc" }, { updatedAt: "desc" }],
      take: 36,
      include: {
        user: { select: { id: true, username: true, avatar: true } },
        sourceStory: { select: { id: true, title: true } },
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

    initialProjects = rows.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      workType: p.workType,
      artStyle: p.artStyle,
      coverUrl: p.coverUrl,
      views: p.views,
      likesCount: p.likesCount,
      isLiked: Array.isArray(p.likes) ? p.likes.length > 0 : false,
      updatedAt: p.updatedAt.toISOString(),
      user: p.user,
      sourceStory: p.sourceStory,
      comicChapters: p.comicChapters,
      _count: p._count,
      characters: p.characters,
      pages: p.pages,
      novelChapters: p.novelChapters,
    }));
  } catch {
    initialProjects = [];
  }

  return <StudioShowcaseView initialProjects={initialProjects} />;
}
