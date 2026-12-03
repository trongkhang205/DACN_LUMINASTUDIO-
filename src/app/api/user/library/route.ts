import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const userId = (session.user as any).id;

    // Lấy song song bookmarks và lịch sử đọc để tối ưu tốc độ
    const [bookmarks, history] = await Promise.all([
      prisma.bookmark.findMany({
        where: { userId },
        include: { story: true },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.readingHistory.findMany({
        where: { userId },
        include: { story: true, chapter: true },
        orderBy: { lastReadAt: 'desc' }
      })
    ]);

    return NextResponse.json({
      bookmarks: bookmarks.map(b => b.story),
      history: history.map(h => ({
        ...h.story,
        lastChapter: {
          id: h.chapter.id,
          number: h.chapter.chapterNumber,
          title: h.chapter.title
        },
        lastReadAt: h.lastReadAt
      }))
    });

  } catch (error) {
    console.error("Library API Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}
