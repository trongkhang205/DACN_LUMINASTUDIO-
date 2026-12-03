import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });

    const { chapterId, novelId } = await req.json();
    const userId = (session.user as any).id;

    // Lưu hoặc cập nhật lịch sử đọc
    const historyPromise = prisma.readingHistory.upsert({
      where: {
        userId_storyId: {
          userId,
          storyId: novelId
        }
      },
      update: {
        chapterId: chapterId,
        lastReadAt: new Date()
      },
      create: {
        userId,
        storyId: novelId,
        chapterId: chapterId
      }
    });

    // Tăng lượt xem cho truyện
    const viewPromise = prisma.story.update({
      where: { id: novelId },
      data: { views: { increment: 1 } }
    });

    const [history] = await Promise.all([historyPromise, viewPromise]);

    return NextResponse.json(history);
  } catch (error: any) {
    console.error("History Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) return NextResponse.json([], { status: 401 });

    const userId = (session.user as any).id;
    const history = await prisma.readingHistory.findMany({
      where: { userId },
      select: {
        id: true,
        lastReadAt: true,
        story: {
          select: {
            id: true,
            title: true,
            coverImage: true,
            author: true,
          }
        },
        chapter: {
          select: {
            id: true,
            title: true,
            chapterNumber: true,
          }
        }
      },
      orderBy: { lastReadAt: 'desc' },
      take: 50, // Giới hạn tối đa 50 records
    });

    return NextResponse.json(history);
  } catch (error) {
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}
