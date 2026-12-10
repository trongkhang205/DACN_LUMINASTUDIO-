import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get("q") || "";
    const category = searchParams.get("category");
    const status = searchParams.get("status"); // 0: Ongoing, 1: Completed
    const sort = searchParams.get("sort") || "newest"; // newest, views, rating

    const where: any = {};
    
    // Tìm kiếm theo text (hỗ trợ cả tên Tiếng Việt lẫn tên gốc ngoại ngữ!)
    if (query.length >= 2) {
      where.OR = [
        { title: { contains: query } },
        { originalTitle: { contains: query } },
        { author: { contains: query } },
      ];
    }

    // Lọc theo thể loại
    if (category && category !== 'all') {
      where.category = { contains: category };
    }

    // Lọc theo trạng thái
    if (status !== null && status !== undefined && status !== "") {
      where.status = parseInt(status);
    }

    // Sắp xếp
    let orderBy: any = { createdAt: 'desc' };
    if (sort === 'views') orderBy = { views: 'desc' };
    if (sort === 'rating') orderBy = { rating: 'desc' };

    const stories = await prisma.story.findMany({
      where,
      orderBy,
      take: 20,
      select: {
          id: true,
          title: true,
          originalTitle: true,
          author: true,
          coverImage: true,
          type: true,
          category: true,
          rating: true,
          views: true,
          status: true
      }
    });

    return NextResponse.json(stories);
  } catch (error) {
    console.error("Search Error:", error);
    return NextResponse.json({ message: "Search failed" }, { status: 500 });
  }
}
