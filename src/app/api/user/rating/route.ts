import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

// ═══ [V18-GĐ1] Đánh giá sao chuẩn SQL Server (bảng StoryRating + $transaction + aggregate chính xác 100%, chống spam) ═══
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id as string | undefined;
  if (!userId) {
    return NextResponse.json({ error: "Vui lòng đăng nhập để đánh giá" }, { status: 401 });
  }

  const rl = checkRateLimit(`rating:${userId}`, 12, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Bạn thao tác quá nhanh, vui lòng chờ ${rl.retryAfterSec} giây.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const novelId = typeof body?.novelId === "string" ? body.novelId.trim() : "";
    const ratingNum = Number(body?.rating);

    if (!novelId) {
      return NextResponse.json({ error: "Thiếu novelId" }, { status: 400 });
    }
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return NextResponse.json({ error: "Rating phải là số nguyên từ 1 đến 5" }, { status: 400 });
    }

    const story = await prisma.story.findUnique({
      where: { id: novelId, isApproved: true },
      select: { id: true },
    });
    if (!story) {
      return NextResponse.json({ error: "Không tìm thấy truyện" }, { status: 404 });
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.storyRating.upsert({
        where: { userId_storyId: { userId, storyId: novelId } },
        update: { rating: ratingNum },
        create: { userId, storyId: novelId, rating: ratingNum },
      });

      const agg = await tx.storyRating.aggregate({
        where: { storyId: novelId },
        _avg: { rating: true },
        _count: { rating: true },
      });

      const exactAvg = agg._avg.rating ?? ratingNum;
      const newCount = agg._count.rating;
      const roundedRating = Math.max(1, Math.min(5, Math.round(exactAvg * 10) / 10));

      await tx.story.update({
        where: { id: novelId },
        data: { rating: roundedRating, ratingCount: newCount },
      });

      return { newRating: roundedRating, newCount };
    });

    return NextResponse.json({
      success: true,
      newRating: result.newRating,
      newCount: result.newCount,
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return NextResponse.json({ error: "Đang xử lý đánh giá trước đó, vui lòng thử lại." }, { status: 409 });
    }
    console.error("[Rating API Error]:", error);
    return NextResponse.json({ error: "Lỗi hệ thống" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const novelId = searchParams.get("novelId")?.trim();

  if (!novelId) {
    return NextResponse.json({ error: "Thiếu novelId" }, { status: 400 });
  }

  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;

    const [story, existing] = await Promise.all([
      prisma.story.findUnique({
        where: { id: novelId, isApproved: true },
        select: { rating: true, ratingCount: true },
      }),
      userId
        ? prisma.storyRating.findUnique({
            where: { userId_storyId: { userId, storyId: novelId } },
            select: { rating: true },
          })
        : Promise.resolve(null),
    ]);

    if (!story) {
      return NextResponse.json({ error: "Không tìm thấy truyện" }, { status: 404 });
    }

    return NextResponse.json({
      rating: story.rating,
      ratingCount: story.ratingCount,
      userRating: existing?.rating ?? null,
    });
  } catch (error: any) {
    return NextResponse.json({ error: "Lỗi hệ thống" }, { status: 500 });
  }
}
