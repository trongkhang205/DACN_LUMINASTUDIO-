import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

// ═══ [V18-GĐ1] Race-safe Bookmark Toggle + phân trang GET gọn nhẹ (0% lỗi 500 khi double-click/spam) ═══
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const rl = checkRateLimit(`bookmark:${userId}`, 25, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { message: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const novelId = typeof body?.novelId === "string" ? body.novelId.trim() : "";
    if (!novelId) {
      return NextResponse.json({ message: "Thiếu novelId" }, { status: 400 });
    }

    const deleted = await prisma.bookmark.deleteMany({
      where: { userId, storyId: novelId },
    });

    if (deleted.count > 0) {
      return NextResponse.json({ bookmarked: false, message: "Đã xóa khỏi tủ sách" });
    }

    const story = await prisma.story.findUnique({
      where: { id: novelId },
      select: { id: true, isApproved: true },
    });
    if (!story || !story.isApproved) {
      return NextResponse.json({ message: "Không tìm thấy truyện" }, { status: 404 });
    }

    try {
      await prisma.bookmark.create({
        data: { userId, storyId: novelId },
      });
      return NextResponse.json({ bookmarked: true, message: "Đã thêm vào tủ sách" });
    } catch (err: any) {
      if (err?.code === "P2002") {
        return NextResponse.json({ bookmarked: true, message: "Đã thêm vào tủ sách" });
      }
      if (err?.code === "P2003") {
        return NextResponse.json({ message: "Không tìm thấy truyện" }, { status: 404 });
      }
      throw err;
    }
  } catch (error: any) {
    console.error("Bookmark Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const novelId = searchParams.get("novelId")?.trim();

    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) return NextResponse.json({ bookmarked: false });

    if (novelId) {
      const bookmark = await prisma.bookmark.findFirst({
        where: { userId, storyId: novelId, story: { isApproved: true } },
        select: { id: true },
      });
      return NextResponse.json({ bookmarked: !!bookmark });
    }

    const bookmarks = await prisma.bookmark.findMany({
      where: { userId, story: { isApproved: true } },
      orderBy: { createdAt: "desc" },
      take: 60,
      include: {
        story: {
          select: {
            id: true,
            title: true,
            author: true,
            coverImage: true,
            category: true,
            status: true,
            type: true,
            rating: true,
            ratingCount: true,
            views: true,
          },
        },
      },
    });

    return NextResponse.json(bookmarks);
  } catch (error) {
    console.error("Bookmark GET Error:", error);
    return NextResponse.json({ message: "Lỗi tải tủ sách" }, { status: 500 });
  }
}
