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

    // Kiểm tra xem đã like chưa
    const existingLike = await prisma.like.findUnique({
      where: {
        userId_storyId: {
          userId,
          storyId: novelId
        }
      }
    });

    if (existingLike) {
      // Nếu có rồi thì xóa (Toggle off)
      await prisma.like.delete({
        where: { id: existingLike.id }
      });
      return NextResponse.json({ liked: false, message: "Đã bỏ thích" });
    } else {
      // Nếu chưa có thì thêm (Toggle on)
      await prisma.like.create({
        data: {
          userId,
          storyId: novelId
        }
      });
      return NextResponse.json({ liked: true, message: "Đã thích thực thể này!" });
    }

  } catch (error: any) {
    console.error("Like Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống Like" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const novelId = searchParams.get("novelId");
  
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ liked: false });

  const userId = (session.user as any).id;

  if (novelId) {
    const like = await prisma.like.findUnique({
      where: {
        userId_storyId: {
          userId,
          storyId: novelId
        }
      }
    });
    return NextResponse.json({ liked: !!like });
  }

  return NextResponse.json({ message: "novelId required" }, { status: 400 });
}
