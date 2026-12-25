import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deleteStudioUploadSafely } from "@/lib/studio/page-composer";
import { z } from "zod";

const UpdateCharSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  alias: z.string().trim().max(200).optional().nullable(),
  role: z.string().trim().max(80).optional(),
  personality: z.string().trim().max(10_000).optional().nullable(),
  catchphrase: z.string().trim().max(2_000).optional().nullable(),
  appearancePromptEn: z.string().trim().min(5).max(8_000).optional(),
  negativePromptEn: z.string().trim().max(2_000).optional().nullable(),
  allowRemix: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const existing = await prisma.studioCharacter.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Không tìm thấy nhân vật." }, { status: 404 });
    }
    if (existing.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không có quyền chỉnh sửa nhân vật này." }, { status: 403 });
    }

    const parsed = UpdateCharSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Dữ liệu cập nhật không hợp lệ." }, { status: 400 });
    }

    const character = await prisma.studioCharacter.update({
      where: { id },
      data: parsed.data,
    });
    return NextResponse.json({ success: true, character });
  } catch (err) {
    console.error("[API Studio Character PATCH] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi cập nhật nhân vật." }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const existing = await prisma.studioCharacter.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Không tìm thấy nhân vật." }, { status: 404 });
    }
    if (existing.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không có quyền xóa nhân vật này." }, { status: 403 });
    }

    await prisma.studioCharacter.delete({ where: { id } });

    // [V34-B01] Chỉ xóa file vật lý nếu thuộc thư mục của user hiện tại VÀ không còn nhân vật/bộ truyện nào khác (bản gốc hoặc bản Remix) dùng chung URL!
    const candidates: string[] = [];
    if (existing.avatarUrl) candidates.push(existing.avatarUrl);
    if (existing.variantsJson) {
      try {
        const variants = JSON.parse(existing.variantsJson);
        if (Array.isArray(variants)) {
          for (const v of variants) {
            if (v?.imageUrl) candidates.push(v.imageUrl);
          }
        }
      } catch {
        // ignore
      }
    }
    for (const url of new Set(candidates)) {
      const [charRefs, projRefs] = await Promise.all([
        prisma.studioCharacter.count({ where: { avatarUrl: url } }),
        prisma.studioProject.count({ where: { coverUrl: url } }),
      ]);
      if (charRefs === 0 && projRefs === 0) {
        deleteStudioUploadSafely(url, userId);
      }
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[API Studio Character DELETE] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi xóa nhân vật." }, { status: 500 });
  }
}
