import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminGuard } from "@/lib/auth-utils";
import { deleteStorySafely, revalidateCatalogCaches } from "@/lib/story-delete";

export async function POST(req: Request) {
  try {
    const denied = await adminGuard();
    if (denied) return denied;

    const body = await req.json().catch(() => null);
    const storyId = typeof body?.storyId === "string" ? body.storyId.trim() : "";
    const action = body?.action;
    const updateData = body?.updateData;

    if (!storyId) {
      return NextResponse.json({ error: "Thiếu ID truyện" }, { status: 400 });
    }

    if (action === "approve") {
      const safeData: Record<string, unknown> = { isApproved: true };
      if (updateData && typeof updateData === "object") {
        const u = updateData as Record<string, unknown>;
        if (typeof u.title === "string" && u.title.trim()) safeData.title = u.title.trim().slice(0, 250);
        if (typeof u.author === "string") safeData.author = u.author.trim().slice(0, 160);
        if (typeof u.description === "string") safeData.description = u.description;
        if (typeof u.category === "string") safeData.category = u.category.trim().slice(0, 120);
        if (typeof u.tags === "string") safeData.tags = u.tags.slice(0, 500);
        if (typeof u.coverImage === "string" && u.coverImage.trim()) safeData.coverImage = u.coverImage.trim().slice(0, 1000);
        if (typeof u.sourceUrl === "string") safeData.sourceUrl = u.sourceUrl.trim().slice(0, 1000);
        if (typeof u.status === "number" && Number.isInteger(u.status) && u.status >= 0 && u.status <= 2) {
          safeData.status = u.status;
        }
        if (typeof u.type === "number" && Number.isInteger(u.type) && (u.type === 0 || u.type === 1)) {
          safeData.type = u.type;
        }
      }

      const story = await prisma.story.update({
        where: { id: storyId },
        data: safeData,
      });
      revalidateCatalogCaches(storyId);
      return NextResponse.json({ message: "Đã phê duyệt truyện thành công", story });
    } else if (action === "reject") {
      const result = await deleteStorySafely(storyId);
      if (!result.deleted) {
        return NextResponse.json({ error: "Không tìm thấy truyện để từ chối" }, { status: 404 });
      }
      return NextResponse.json({ message: "Đã từ chối và xóa truyện" });
    }

    return NextResponse.json({ error: "Hành động không hợp lệ" }, { status: 400 });
  } catch (error: any) {
    if (error?.code === "P2025") {
      return NextResponse.json({ error: "Không tìm thấy truyện" }, { status: 404 });
    }
    console.error("Admin Approval Error:", error);
    return NextResponse.json({ error: "Lỗi xử lý phê duyệt truyện" }, { status: 500 });
  }
}
