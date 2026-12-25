import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const STORY_CARD_SELECT = {
  id: true,
  title: true,
  originalTitle: true,
  author: true,
  coverImage: true,
  category: true,
  status: true,
  type: true,
  rating: true,
  views: true,
  isApproved: true,
  createdAt: true,
  _count: { select: { chapters: true } },
} as const;

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const rawLimit = Number(searchParams.get("limit") || 100);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(200, Math.floor(rawLimit)) : 100;

    // [V37-H09 + V40-G07.3] Chỉ select metadata gọn nhẹ và chỉ trả về truyện đang hiển thị công khai (không xóa lịch sử gốc)
    const [bookmarks, history] = await Promise.all([
      prisma.bookmark.findMany({
        where: { userId, story: { isApproved: true } },
        select: {
          createdAt: true,
          story: { select: STORY_CARD_SELECT },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      prisma.readingHistory.findMany({
        where: { userId, story: { isApproved: true } },
        select: {
          lastReadAt: true,
          story: { select: STORY_CARD_SELECT },
          chapter: {
            select: {
              id: true,
              chapterNumber: true,
              title: true,
            },
          },
        },
        orderBy: { lastReadAt: "desc" },
        take: limit,
      }),
    ]);

    return NextResponse.json({
      bookmarks: bookmarks.map((b) => ({
        ...b.story,
        totalChapters: b.story._count.chapters,
      })),
      history: history.map((h) => ({
        ...h.story,
        totalChapters: h.story._count.chapters,
        lastChapter: {
          id: h.chapter.id,
          number: h.chapter.chapterNumber,
          title: h.chapter.title,
        },
        lastReadAt: h.lastReadAt,
      })),
    });
  } catch (error) {
    console.error("Library API Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}
