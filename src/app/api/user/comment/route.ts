import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const storyId = searchParams.get("storyId");
  const chapterId = searchParams.get("chapterId");
  const rawPage = Number(searchParams.get("page") || 1);
  const rawLimit = Number(searchParams.get("limit") || 30);

  if (!storyId) return NextResponse.json({ message: "storyId is required" }, { status: 400 });

  // [V18-GĐ1] Giới hạn page <= 100 tránh SQL OFFSET khổng lồ
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(100, Math.floor(rawPage)) : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(50, Math.floor(rawLimit)) : 30;

  try {
    const session = await getServerSession(authOptions);
    const isAdminUser = Number((session?.user as { role?: number } | undefined)?.role || 0) >= 1;
    const story = await prisma.story.findUnique({
      where: { id: storyId },
      select: { id: true, isApproved: true },
    });
    if (!story || (!story.isApproved && !isAdminUser)) {
      return NextResponse.json({ message: "Không tìm thấy truyện tương ứng" }, { status: 404 });
    }

    const comments = await prisma.comment.findMany({
      where: {
        storyId,
        chapterId: chapterId || null,
      },
      include: {
        user: {
          select: {
            username: true,
            avatar: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    });
    return NextResponse.json(comments);
  } catch (error) {
    console.error("Comment GET Error:", error);
    return NextResponse.json({ message: "Lỗi tải bình luận" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const rateKey = `comment:${(session.user as any).id || getClientIp(req)}`;
  const rl = checkRateLimit(rateKey, 6, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { message: `Bạn gửi bình luận quá nhanh. Vui lòng chờ ${rl.retryAfterSec} giây.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const storyId = typeof body?.storyId === "string" ? body.storyId.trim() : "";
    const chapterId = typeof body?.chapterId === "string" ? body.chapterId.trim() : "";
    const content = typeof body?.content === "string" ? body.content.trim() : "";

    if (!content || content.length < 2) {
      return NextResponse.json({ message: "Bình luận quá ngắn (tối thiểu 2 ký tự)" }, { status: 400 });
    }
    if (content.length > 1000) {
      return NextResponse.json({ message: "Bình luận tối đa 1000 ký tự" }, { status: 400 });
    }
    if (!storyId) return NextResponse.json({ message: "Thiếu storyId" }, { status: 400 });

    // [V18-GĐ1] Dùng trực tiếp session.user.id (bỏ 1 truy vấn prisma.user.findUnique thừa) + bắt P2003 -> 404
    const sessionUserId = (session.user as any)?.id as string | undefined;
    let userId = sessionUserId;
    if (!userId) {
      const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
      if (!user) return NextResponse.json({ message: "User not found" }, { status: 404 });
      userId = user.id;
    }

    // [V37-M03] Xác thực story đã duyệt công khai (trừ Admin) và chapterId (nếu có) thuộc đúng storyId
    const isAdminUser = Number((session.user as any)?.role || 0) >= 1;
    const story = await prisma.story.findUnique({
      where: { id: storyId },
      select: { id: true, isApproved: true },
    });
    if (!story || (!story.isApproved && !isAdminUser)) {
      return NextResponse.json({ message: "Không tìm thấy truyện tương ứng" }, { status: 404 });
    }
    if (chapterId) {
      const chap = await prisma.chapter.findFirst({
        where: { id: chapterId, storyId },
        select: { id: true },
      });
      if (!chap) {
        return NextResponse.json({ message: "Chương không thuộc bộ truyện này" }, { status: 400 });
      }
    }

    const comment = await prisma.comment.create({
      data: {
        content,
        userId,
        storyId,
        chapterId: chapterId || null,
      },
      include: {
        user: {
          select: {
            username: true,
            avatar: true,
          },
        },
      },
    });

    return NextResponse.json(comment);
  } catch (error: any) {
    if (error?.code === "P2003") {
      return NextResponse.json({ message: "Không tìm thấy truyện hoặc chương tương ứng" }, { status: 404 });
    }
    console.error("Comment POST Error:", error);
    return NextResponse.json({ message: "Không thể gửi bình luận lúc này" }, { status: 500 });
  }
}
