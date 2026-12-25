import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

// ═══ [V18-GĐ1] Race-safe Like Toggle: dùng deleteMany + bắt P2002/P2003 (0% lỗi 500 khi double-click/spam) ═══
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const rl = checkRateLimit(`like:${userId}`, 25, 60_000);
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

    const story = await prisma.story.findUnique({
      where: { id: novelId, isApproved: true },
      select: { id: true },
    });
    if (!story) {
      return NextResponse.json({ message: "Không tìm thấy truyện" }, { status: 404 });
    }

    const deleted = await prisma.like.deleteMany({
      where: { userId, storyId: novelId },
    });

    if (deleted.count > 0) {
      return NextResponse.json({ liked: false, message: "Đã bỏ thích" });
    }

    try {
      await prisma.like.create({
        data: { userId, storyId: novelId },
      });
      return NextResponse.json({ liked: true, message: "Đã thích truyện này!" });
    } catch (err: any) {
      if (err?.code === "P2002") {
        return NextResponse.json({ liked: true, message: "Đã thích truyện này!" });
      }
      if (err?.code === "P2003") {
        return NextResponse.json({ message: "Không tìm thấy truyện" }, { status: 404 });
      }
      throw err;
    }
  } catch (error: any) {
    console.error("Like Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống Like" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const novelId = searchParams.get("novelId")?.trim();

    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) return NextResponse.json({ liked: false });

    if (novelId) {
      const like = await prisma.like.findFirst({
        where: { userId, storyId: novelId, story: { isApproved: true } },
        select: { id: true },
      });
      return NextResponse.json({ liked: !!like });
    }

    return NextResponse.json({ message: "novelId required" }, { status: 400 });
  } catch {
    return NextResponse.json({ liked: false });
  }
}
