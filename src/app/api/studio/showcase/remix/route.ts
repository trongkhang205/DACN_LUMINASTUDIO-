import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const RemixSchema = z.object({
  characterId: z.string().min(1),
  targetProjectId: z.string().optional(),
});

/**
 * Remix / Mượn nhân vật công khai từ cộng đồng đưa thẳng vào Bộ Truyện của người đọc hiện tại
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để mượn nhân vật vào Studio của bạn." },
        { status: 401 }
      );
    }

    const parsed = RemixSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Thiếu characterId." }, { status: 400 });
    }

    const sourceChar = await prisma.studioCharacter.findUnique({
      where: { id: parsed.data.characterId },
      include: { project: true },
    });

    if (!sourceChar || !sourceChar.project.isPublic || !sourceChar.allowRemix) {
      return NextResponse.json(
        { success: false, message: "Nhân vật này không mở quyền Remix." },
        { status: 403 }
      );
    }

    let projectId = parsed.data.targetProjectId;
    if (projectId) {
      const own = await prisma.studioProject.findUnique({ where: { id: projectId } });
      if (!own || own.userId !== userId) projectId = undefined;
    }

    if (!projectId) {
      const latest = await prisma.studioProject.findFirst({
        where: { userId },
        orderBy: { updatedAt: "desc" },
      });
      if (latest) {
        projectId = latest.id;
      } else {
        const created = await prisma.studioProject.create({
          data: {
            userId,
            title: `Vũ trụ Remix — ${sourceChar.name}`,
            artStyle: sourceChar.project.artStyle,
            sourceStoryId: sourceChar.project.sourceStoryId,
            coverUrl: sourceChar.avatarUrl,
          },
        });
        projectId = created.id;
      }
    }

    const cloned = await prisma.studioCharacter.create({
      data: {
        projectId,
        userId,
        name: sourceChar.name,
        alias: sourceChar.alias,
        role: sourceChar.role,
        userPromptVi: sourceChar.userPromptVi,
        personality: sourceChar.personality,
        catchphrase: sourceChar.catchphrase,
        appearancePromptEn: sourceChar.appearancePromptEn,
        negativePromptEn: sourceChar.negativePromptEn,
        avatarUrl: sourceChar.avatarUrl,
        variantsJson: sourceChar.variantsJson,
        seed: sourceChar.seed,
        allowRemix: true,
      },
    });

    return NextResponse.json({
      success: true,
      character: cloned,
      projectId,
      message: `Đã đưa "${sourceChar.name}" vào dàn nhân vật Studio của bạn!`,
    });
  } catch (err) {
    console.error("[API Showcase Remix] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể remix nhân vật lúc này." }, { status: 500 });
  }
}
