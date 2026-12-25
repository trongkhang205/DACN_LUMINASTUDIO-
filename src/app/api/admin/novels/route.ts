import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { revalidateCatalogCaches } from "@/lib/story-delete";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const { searchParams } = new URL(req.url);
    const rawLimit = Number(searchParams.get("limit") || 200);
    const rawPage = Number(searchParams.get("page") || 1);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(500, Math.floor(rawLimit)) : 200;
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(100, Math.floor(rawPage)) : 1;

    const stories = await prisma.story.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        title: true,
        author: true,
        description: true,
        type: true,
        category: true,
        status: true,
        coverImage: true,
        rating: true,
        tags: true,
        createdAt: true,
        isApproved: true,
        sourceUrl: true,
        _count: { select: { chapters: true } },
      },
    });

    return NextResponse.json(
      stories.map((s) => ({
        id: s.id,
        title: s.title,
        author: s.author,
        description: s.description,
        type: s.type,
        category: s.category,
        status: s.status,
        coverImage: s.coverImage,
        rating: s.rating,
        tags: s.tags,
        createdAt: s.createdAt,
        isApproved: s.isApproved,
        sourceUrl: s.sourceUrl,
        chapterCount: s._count.chapters,
      }))
    );
  } catch (error) {
    console.error("[GET /api/admin/novels] Error:", error);
    return NextResponse.json({ message: "Lỗi tải danh sách truyện" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const data = await req.json().catch(() => null);
    const title = typeof data?.title === "string" ? data.title.trim() : "";

    if (!title) {
      return NextResponse.json({ message: "Thiếu tiêu đề truyện" }, { status: 400 });
    }

    const typeNum = Number(data.type ?? 0);
    const statusNum = Number(data.status ?? 0);
    if (!Number.isInteger(typeNum) || (typeNum !== 0 && typeNum !== 1)) {
      return NextResponse.json({ message: "Loại truyện không hợp lệ" }, { status: 400 });
    }
    if (!Number.isInteger(statusNum) || statusNum < 0 || statusNum > 2) {
      return NextResponse.json({ message: "Trạng thái truyện không hợp lệ" }, { status: 400 });
    }

    const newStory = await prisma.story.create({
      data: {
        title: title.slice(0, 250),
        author: typeof data.author === "string" && data.author.trim() ? data.author.trim().slice(0, 160) : "Đang cập nhật",
        description: typeof data.description === "string" ? data.description : "",
        category: typeof data.category === "string" && data.category.trim() ? data.category.trim().slice(0, 120) : "Huyền Huyễn",
        sourceUrl: typeof data.sourceUrl === "string" && data.sourceUrl.trim() ? data.sourceUrl.trim().slice(0, 1000) : null,
        type: typeNum,
        status: statusNum,
        coverImage: typeof data.coverImage === "string" && data.coverImage.trim() ? data.coverImage.trim().slice(0, 1000) : "/placeholder-cover.jpg",
        tags: typeof data.tags === "string" ? data.tags.slice(0, 500) : "",
        isApproved: true,
      },
    });

    revalidateCatalogCaches(newStory.id);
    return NextResponse.json(newStory);
  } catch (error) {
    console.error("Lỗi tạo truyện:", error);
    return NextResponse.json({ message: "Lỗi hệ thống khi tạo truyện" }, { status: 500 });
  }
}
