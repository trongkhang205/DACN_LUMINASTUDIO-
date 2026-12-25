import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminGuard } from "@/lib/auth-utils";

export async function GET(req: Request) {
  try {
    const denied = await adminGuard();
    if (denied) return denied;

    const { searchParams } = new URL(req.url);
    const rawLimit = Number(searchParams.get("limit") || 200);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(500, Math.floor(rawLimit)) : 200;

    const pendingStories = await prisma.story.findMany({
      where: { isApproved: false },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return NextResponse.json(pendingStories);
  } catch (error) {
    console.error("[GET /api/admin/story/pending] Error:", error);
    return NextResponse.json({ error: "Lỗi tải danh sách truyện chờ duyệt" }, { status: 500 });
  }
}
