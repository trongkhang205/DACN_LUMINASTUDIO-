import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const LikeSchema = z.object({
  projectId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập để thả tim." }, { status: 401 });
    }

    const parsed = LikeSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Thiếu projectId." }, { status: 400 });
    }

    const { projectId } = parsed.data;
    const project = await prisma.studioProject.findUnique({ where: { id: projectId } });
    if (!project || !project.isPublic) {
      return NextResponse.json({ success: false, message: "Không tìm thấy tác phẩm công khai." }, { status: 404 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.studioShowcaseLike.findUnique({
        where: { userId_projectId: { userId, projectId } },
      });

      let liked: boolean;
      if (existing) {
        await tx.studioShowcaseLike.deleteMany({ where: { userId, projectId } });
        liked = false;
      } else {
        try {
          await tx.studioShowcaseLike.create({ data: { userId, projectId } });
          liked = true;
        } catch (err: any) {
          if (err?.code === "P2002") {
            liked = true;
          } else {
            throw err;
          }
        }
      }

      const exactCount = await tx.studioShowcaseLike.count({ where: { projectId } });
      await tx.studioProject.update({
        where: { id: projectId },
        data: { likesCount: exactCount },
      });

      return { liked, likesCount: exactCount };
    });

    return NextResponse.json({
      success: true,
      liked: result.liked,
      likesCount: result.likesCount,
    });
  } catch (err) {
    console.error("[API Showcase Like] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi cập nhật lượt thích." }, { status: 500 });
  }
}
