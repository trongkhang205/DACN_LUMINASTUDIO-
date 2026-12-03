import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

interface RatingRecord {
  rating: number;
  updatedAt: number;
}

// In-memory cache chống spam đánh giá theo cặp userId:novelId
const ratingCache = new Map<string, RatingRecord>();

const CLEANUP_INTERVAL = 1000 * 60 * 60; // 1 tiếng
let lastCleanup = Date.now();

function cleanCacheIfNeeded() {
  const now = Date.now();
  if (now - lastCleanup > CLEANUP_INTERVAL) {
    lastCleanup = now;
    const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 ngày
    for (const [key, record] of ratingCache.entries()) {
      if (now - record.updatedAt > maxAge) {
        ratingCache.delete(key);
      }
    }
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id;
  if (!userId) {
    return NextResponse.json({ error: "Vui lòng đăng nhập để đánh giá" }, { status: 401 });
  }

  try {
    const { novelId, rating } = await req.json();

    // Validate input
    if (!novelId) {
      return NextResponse.json({ error: "Thiếu novelId" }, { status: 400 });
    }
    const ratingNum = Number(rating);
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return NextResponse.json({ error: "Rating phải là số nguyên từ 1 đến 5" }, { status: 400 });
    }

    cleanCacheIfNeeded();

    const cacheKey = `${userId}:${novelId}`;
    const previous = ratingCache.get(cacheKey);
    const now = Date.now();

    // Chặn click spam liên tục (< 2 giây)
    if (previous && now - previous.updatedAt < 2000) {
      return NextResponse.json({ error: "Bạn thao tác quá nhanh, vui lòng chờ giây lát" }, { status: 429 });
    }

    // Lấy thông tin rating hiện tại
    const story = await prisma.story.findUnique({
      where: { id: novelId },
      select: { rating: true, ratingCount: true },
    });

    if (!story) {
      return NextResponse.json({ error: "Không tìm thấy truyện" }, { status: 404 });
    }

    // Nếu người dùng đánh giá lại đúng số sao cũ đã lưu
    if (previous && previous.rating === ratingNum) {
      return NextResponse.json({
        success: true,
        message: `Bạn đã đánh giá ${ratingNum} sao cho truyện này rồi!`,
        newRating: story.rating,
        newCount: story.ratingCount,
      });
    }

    let newCount = story.ratingCount;
    let newRating = story.rating;

    if (previous) {
      // Người dùng đã đánh giá và giờ muốn đổi số sao:
      // Tính lại trung bình cộng dựa trên chênh lệch điểm, KHÔNG tăng newCount
      const currentTotal = story.rating * story.ratingCount;
      const newTotal = currentTotal - previous.rating + ratingNum;
      newRating = newCount > 0 ? newTotal / newCount : ratingNum;
    } else {
      // Lần đầu tiên đánh giá truyện này
      newCount = story.ratingCount + 1;
      newRating = (story.rating * story.ratingCount + ratingNum) / newCount;
    }

    // Giới hạn trong khoảng 1 -> 5, làm tròn 1 chữ số thập phân
    const roundedRating = Math.max(1, Math.min(5, Math.round(newRating * 10) / 10));

    await prisma.story.update({
      where: { id: novelId },
      data: {
        rating: roundedRating,
        ratingCount: newCount,
      },
    });

    // Cập nhật bộ nhớ đệm
    ratingCache.set(cacheKey, { rating: ratingNum, updatedAt: now });

    return NextResponse.json({
      success: true,
      newRating: roundedRating,
      newCount,
    });
  } catch (error: any) {
    console.error("[Rating API Error]:", error);
    return NextResponse.json({ error: "Lỗi hệ thống" }, { status: 500 });
  }
}

// Lấy rating hiện tại của truyện
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const novelId = searchParams.get("novelId");

  if (!novelId) {
    return NextResponse.json({ error: "Thiếu novelId" }, { status: 400 });
  }

  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;

    const story = await prisma.story.findUnique({
      where: { id: novelId },
      select: { rating: true, ratingCount: true },
    });

    if (!story) {
      return NextResponse.json({ error: "Không tìm thấy truyện" }, { status: 404 });
    }

    const userRating = userId ? ratingCache.get(`${userId}:${novelId}`)?.rating : undefined;

    return NextResponse.json({
      rating: story.rating,
      ratingCount: story.ratingCount,
      userRating: userRating || null,
    });
  } catch (error: any) {
    return NextResponse.json({ error: "Lỗi hệ thống" }, { status: 500 });
  }
}
