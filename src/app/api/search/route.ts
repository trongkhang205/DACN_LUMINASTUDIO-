import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { searchAndPaginateStories } from "@/lib/vietnamese-search";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const query = (searchParams.get("q") || "").trim().slice(0, 100);
    const category = searchParams.get("category");
    const statusRaw = searchParams.get("status"); // 0: Ongoing, 1: Completed
    const sort = searchParams.get("sort") || "newest"; // newest, views, rating
    const withMeta = searchParams.get("withMeta") === "1";
    const rawPage = Number(searchParams.get("page") || 1);
    const rawPageSize = Number(searchParams.get("pageSize") || searchParams.get("limit") || 20);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(200, Math.floor(rawPage)) : 1;
    const pageSize =
      Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(50, Math.floor(rawPageSize)) : 20;

    let parsedStatus: number | null = null;
    if (statusRaw !== null && statusRaw !== undefined && statusRaw !== "") {
      const st = Number.parseInt(statusRaw, 10);
      if (Number.isInteger(st) && (st === 0 || st === 1)) {
        parsedStatus = st;
      }
    }

    const candidates = await prisma.story.findMany({
      where: {
        isApproved: true,
        ...(parsedStatus !== null ? { status: parsedStatus } : {}),
      },
      select: {
        id: true,
        title: true,
        originalTitle: true,
        author: true,
        coverImage: true,
        type: true,
        category: true,
        tags: true,
        rating: true,
        views: true,
        status: true,
        isApproved: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });

    const result = searchAndPaginateStories(candidates, {
      query,
      category,
      status: parsedStatus,
      sort,
      page,
      pageSize,
    });

    const cleanedItems = result.items.map((item) => ({
      id: item.id,
      title: item.title,
      originalTitle: item.originalTitle,
      author: item.author,
      coverImage: item.coverImage,
      type: item.type,
      category: item.category,
      rating: item.rating,
      views: item.views,
      status: item.status,
    }));
    const headers = {
      "X-Total-Count": String(result.totalItems),
      "X-Page": String(result.page),
      "X-Total-Pages": String(result.totalPages),
    };

    if (withMeta) {
      return NextResponse.json(
        {
          items: cleanedItems,
          totalItems: result.totalItems,
          totalPages: result.totalPages,
          page: result.page,
          pageSize: result.pageSize,
        },
        { headers }
      );
    }

    return NextResponse.json(cleanedItems, { headers });
  } catch (error) {
    console.error("Search Error:", error);
    return NextResponse.json({ message: "Search failed" }, { status: 500 });
  }
}
