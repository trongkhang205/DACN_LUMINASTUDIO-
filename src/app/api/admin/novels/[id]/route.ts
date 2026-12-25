import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminGuard } from "@/lib/auth-utils";
import { deleteStorySafely, revalidateCatalogCaches } from "@/lib/story-delete";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const { id } = await params;
    const story = await prisma.story.findUnique({
      where: { id },
    });

    if (!story) return NextResponse.json({ message: "Không tìm thấy truyện" }, { status: 404 });
    return NextResponse.json(story);
  } catch (error) {
    console.error("[GET /api/admin/novels/[id]] Error:", error);
    return NextResponse.json({ message: "Lỗi tải thông tin truyện" }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ message: "Dữ liệu cập nhật không hợp lệ" }, { status: 400 });
    }

    const dataToUpdate: Record<string, unknown> = {};
    if (typeof body.title === "string") {
      const trimmed = body.title.trim();
      if (!trimmed) {
        return NextResponse.json({ message: "Tiêu đề truyện không được để trống" }, { status: 400 });
      }
      dataToUpdate.title = trimmed.slice(0, 250);
    }
    if (typeof body.author === "string") dataToUpdate.author = body.author.trim().slice(0, 160);
    if (typeof body.description === "string") dataToUpdate.description = body.description;
    if (typeof body.category === "string") dataToUpdate.category = body.category.trim().slice(0, 120);
    if (typeof body.coverImage === "string") dataToUpdate.coverImage = body.coverImage.trim().slice(0, 1000);
    if (typeof body.tags === "string") dataToUpdate.tags = body.tags.slice(0, 500);
    if (typeof body.sourceUrl === "string") dataToUpdate.sourceUrl = body.sourceUrl.trim().slice(0, 1000);
    if (typeof body.isApproved === "boolean") dataToUpdate.isApproved = body.isApproved;

    if (body.status !== undefined && body.status !== "") {
      const st = Number(body.status);
      if (!Number.isInteger(st) || st < 0 || st > 2) {
        return NextResponse.json({ message: "Trạng thái không hợp lệ" }, { status: 400 });
      }
      dataToUpdate.status = st;
    }
    if (body.type !== undefined && body.type !== "") {
      const tp = Number(body.type);
      if (!Number.isInteger(tp) || (tp !== 0 && tp !== 1)) {
        return NextResponse.json({ message: "Loại truyện không hợp lệ" }, { status: 400 });
      }
      dataToUpdate.type = tp;
    }
    if (body.rating !== undefined && body.rating !== "") {
      const rt = Number(body.rating);
      if (!Number.isFinite(rt) || rt < 0 || rt > 5) {
        return NextResponse.json({ message: "Điểm đánh giá phải từ 0 đến 5" }, { status: 400 });
      }
      dataToUpdate.rating = rt;
    }
    if (body.createdAt !== undefined && body.createdAt !== null && body.createdAt !== "") {
      const parsedDate = new Date(body.createdAt);
      if (Number.isNaN(parsedDate.getTime())) {
        return NextResponse.json({ message: "Ngày tạo không hợp lệ" }, { status: 400 });
      }
      dataToUpdate.createdAt = parsedDate;
    }

    if (Object.keys(dataToUpdate).length === 0) {
      return NextResponse.json({ message: "Không có trường dữ liệu nào để cập nhật" }, { status: 400 });
    }

    const updatedStory = await prisma.story.update({
      where: { id },
      data: dataToUpdate,
    });

    revalidateCatalogCaches(id);
    return NextResponse.json(updatedStory);
  } catch (error: any) {
    if (error?.code === "P2025") {
      return NextResponse.json({ message: "Không tìm thấy truyện cần cập nhật" }, { status: 404 });
    }
    console.error("[PUT /api/admin/novels/[id]] Error:", error);
    return NextResponse.json({ message: "Lỗi cập nhật thông tin truyện" }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body.isApproved === "undefined") {
      return NextResponse.json({ message: "Thiếu trạng thái isApproved" }, { status: 400 });
    }

    const updated = await prisma.story.update({
      where: { id },
      data: { isApproved: Boolean(body.isApproved) },
    });

    revalidateCatalogCaches(id);
    return NextResponse.json(updated);
  } catch (error: any) {
    if (error?.code === "P2025") {
      return NextResponse.json({ message: "Không tìm thấy truyện" }, { status: 404 });
    }
    console.error("[PATCH /api/admin/novels/[id]] Error:", error);
    return NextResponse.json({ message: "Lỗi cập nhật trạng thái duyệt" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const { id } = await params;
    const result = await deleteStorySafely(id);
    if (!result.deleted) {
      return NextResponse.json({ message: "Không tìm thấy truyện để xóa" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/admin/novels/[id]] Error:", error);
    return NextResponse.json({ message: "Lỗi khi xóa truyện" }, { status: 500 });
  }
}
