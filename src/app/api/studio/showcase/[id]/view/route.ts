import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

/**
 * [V37-A03] POST /api/studio/showcase/[id]/view
 * Tăng lượt xem thật cho tác phẩm công khai (cooldown 15 phút/visitor chống spam).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const visitorKey = (session?.user as { id?: string } | undefined)?.id || getClientIp(req);

    const project = await prisma.studioProject.findUnique({
      where: { id },
      select: { id: true, isPublic: true, views: true },
    });
    if (!project || !project.isPublic) {
      return NextResponse.json({ success: false, message: "Không tìm thấy tác phẩm công khai." }, { status: 404 });
    }

    const rl = checkRateLimit(`showcase-view:${id}:${visitorKey}`, 1, 15 * 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ success: true, views: project.views, throttled: true });
    }

    const updated = await prisma.studioProject.update({
      where: { id },
      data: { views: { increment: 1 } },
      select: { views: true },
    });

    return NextResponse.json({ success: true, views: updated.views });
  } catch (err) {
    console.error("[API Showcase View POST] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể cập nhật lượt xem." }, { status: 500 });
  }
}
