import { productionBusy } from "@/lib/studio/chapter-execution";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deleteUnusedStudioImage } from "@/lib/studio/page-assets";
import { collectPageAssetUrls } from "@/lib/studio/page-payload";
import { z } from "zod";

const UpdateProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(100_000).optional().nullable(),
  workType: z
    .enum(["COMIC_ADAPTATION", "COMIC_ORIGINAL", "NOVEL_ORIGINAL", "CHARACTER_PACK"])
    .optional(),
  artStyle: z.string().trim().min(1).max(40).optional(),
  coverUrl: z.string().max(1000).optional().nullable(),
  isPublic: z.boolean().optional(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;

    const project = await prisma.studioProject.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, username: true, avatar: true } },
        sourceStory: { select: { id: true, title: true, coverImage: true, category: true } },
        characters: { orderBy: { createdAt: "desc" } },
        comicChapters: { orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }] },
        pages: { orderBy: { pageNumber: "asc" } },
        novelChapters: { orderBy: { chapterNumber: "asc" } },
      },
    });

    if (!project) {
      return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
    }
    if (!project.isPublic && project.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không có quyền xem bộ truyện riêng tư này." }, { status: 403 });
    }

    return NextResponse.json({ success: true, project });
  } catch (err) {
    console.error("[API Studio Project GET] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi tải bộ truyện." }, { status: 500 });
  }
}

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

    const existing = await prisma.studioProject.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
    }
    if (existing.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không có quyền chỉnh sửa bộ truyện này." }, { status: 403 });
    }

    const parsed = UpdateProjectSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Dữ liệu cập nhật không hợp lệ." }, { status: 400 });
    }

    const project = await prisma.studioProject.update({
      where: { id },
      data: parsed.data,
      include: {
        sourceStory: { select: { id: true, title: true, coverImage: true, category: true } },
        characters: { orderBy: { createdAt: "desc" } },
        comicChapters: { orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }] },
        pages: { orderBy: { pageNumber: "asc" } },
        novelChapters: { orderBy: { chapterNumber: "asc" } },
      },
    });

    return NextResponse.json({ success: true, project });
  } catch (err) {
    console.error("[API Studio Project PATCH] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi cập nhật bộ truyện." }, { status: 500 });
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

    const existing = await prisma.studioProject.findUnique({
      where: { id },
      include: {
        pages: { select: { composedImageUrl: true, panelsJson: true } },
        characters: { select: { avatarUrl: true, variantsJson: true } },
      },
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Không tìm thấy bộ truyện." }, { status: 404 });
    }
    if (existing.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không có quyền xóa bộ truyện này." }, { status: 403 });
    }

    const production = await prisma.studioRenderJob.findMany({
      where:{projectId:{in:[id]},jobType:"chapter_production"},select:{status:true},
    });
    if (production.some(j=>productionBusy(j.status))) {
      return NextResponse.json({success:false,message:"Hãy hoàn tất hoặc hủy tác vụ Chap trước."},{status:409});
    }

    // Gom toàn bộ đường dẫn ảnh vật lý trong /uploads/studio/ để dọn sạch sau khi xóa DB
    const filesToClean = new Set<string>();
    if (existing.coverUrl) filesToClean.add(existing.coverUrl);
    for (const ch of existing.characters) {
      if (ch.avatarUrl) filesToClean.add(ch.avatarUrl);
      if (ch.variantsJson) {
        try {
          const variants = JSON.parse(ch.variantsJson);
          if (Array.isArray(variants)) {
            for (const v of variants) {
              if (v?.imageUrl) filesToClean.add(v.imageUrl);
            }
          }
        } catch {
          // ignore
        }
      }
    }
    for (const pg of existing.pages) {
      for (const u of collectPageAssetUrls(pg.composedImageUrl, pg.panelsJson)) {
        filesToClean.add(u);
      }
    }

    await prisma.$transaction([
      prisma.studioRenderJob.updateMany({ where: { projectId: id }, data: { projectId: null } }),
      prisma.studioComicPage.deleteMany({ where: { projectId: id } }),
      prisma.studioProject.delete({ where: { id } }),
    ]);
    let cleanedFiles = 0;
    for (const fileUrl of filesToClean) {
      // [V34-B01] Bảo vệ tuyệt đối ảnh gốc của tác giả khác (Remix) & ảnh vẫn đang được tham chiếu ở nơi khác
      const [charRefs, projRefs] = await Promise.all([
        prisma.studioCharacter.count({ where: { avatarUrl: fileUrl } }),
        prisma.studioProject.count({ where: { coverUrl: fileUrl } }),
      ]);
      if (charRefs === 0 && projRefs === 0 && await deleteUnusedStudioImage(fileUrl, userId)) {
        cleanedFiles += 1;
      }
    }
    return NextResponse.json({ success: true, cleanedFiles });
  } catch (err) {
    console.error("[API Studio Project DELETE] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi xóa bộ truyện." }, { status: 500 });
  }
}
