import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const { novelId } = await req.json();
    const userId = (session.user as any).id;

    // Kiểm tra xem đã bookmark chưa
    const existingBookmark = await prisma.bookmark.findUnique({
      where: {
        userId_storyId: {
          userId,
          storyId: novelId
        }
      }
    });

    if (existingBookmark) {
      // Nếu có rồi thì xóa (Toggle off)
      await prisma.bookmark.delete({
        where: { id: existingBookmark.id }
      });
      return NextResponse.json({ bookmarked: false, message: "Đã xóa khỏi tủ sách" });
    } else {
      // Nếu chưa có thì thêm (Toggle on)
      await prisma.bookmark.create({
        data: {
          userId,
          storyId: novelId
        }
      });
      return NextResponse.json({ bookmarked: true, message: "Đã thêm vào tủ sách" });
    }

  } catch (error: any) {
    console.error("Bookmark Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}

// Lấy danh sách bookmark của user (hoặc kiểm tra 1 story cụ thể)
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const novelId = searchParams.get("novelId");
  
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ bookmarked: false });

  const userId = (session.user as any).id;

  if (novelId) {
    const bookmark = await prisma.bookmark.findUnique({
      where: {
        userId_storyId: {
          userId,
          storyId: novelId
        }
      }
    });
    return NextResponse.json({ bookmarked: !!bookmark });
  }

  const bookmarks = await prisma.bookmark.findMany({
    where: { userId },
    include: { story: true }
  });

  return NextResponse.json(bookmarks);
}
