import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

// ═══ [V18-GĐ1] Chống spam lượt xem ảo (cooldown 15 phút/chương/user) + xác thực chapter thuộc novelId + chống P2002 ═══
const gHist = globalThis as unknown as { __luminaViewCooldown?: Map<string, number> };
const viewCooldown = (gHist.__luminaViewCooldown ??= new Map<string, number>());
const VIEW_COOLDOWN_MS = 15 * 60_000;

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });

    const rl = checkRateLimit(`history:${userId}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ ok: true, throttled: true });
    }

    const body = await req.json().catch(() => null);
    const chapterId = typeof body?.chapterId === "string" ? body.chapterId.trim() : "";
    const novelId = typeof body?.novelId === "string" ? body.novelId.trim() : "";
    if (!chapterId || !novelId) {
      return NextResponse.json({ message: "Thiếu novelId hoặc chapterId" }, { status: 400 });
    }

    const validChapter = await prisma.chapter.findFirst({
      where: { id: chapterId, storyId: novelId },
      select: { id: true },
    });
    if (!validChapter) {
      return NextResponse.json({ message: "Chương không thuộc truyện này" }, { status: 404 });
    }

    let history;
    try {
      history = await prisma.readingHistory.upsert({
        where: { userId_storyId: { userId, storyId: novelId } },
        update: { chapterId, lastReadAt: new Date() },
        create: { userId, storyId: novelId, chapterId },
      });
    } catch (err: any) {
      if (err?.code === "P2002") {
        history = await prisma.readingHistory.update({
          where: { userId_storyId: { userId, storyId: novelId } },
          data: { chapterId, lastReadAt: new Date() },
        });
      } else {
        throw err;
      }
    }

    // Chỉ tăng lượt xem tối đa 1 lần mỗi 15 phút cho cùng (userId, chapterId)
    const now = Date.now();
    const viewKey = `${userId}:${chapterId}`;
    const lastView = viewCooldown.get(viewKey) || 0;
    if (now - lastView >= VIEW_COOLDOWN_MS) {
      if (viewCooldown.size > 10_000) viewCooldown.clear();
      viewCooldown.set(viewKey, now);
      await prisma.story
        .update({
          where: { id: novelId },
          data: { views: { increment: 1 } },
        })
        .catch(() => {});
    }

    return NextResponse.json(history);
  } catch (error: any) {
    console.error("History Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) return NextResponse.json([], { status: 401 });

    const history = await prisma.readingHistory.findMany({
      where: { userId },
      select: {
        id: true,
        lastReadAt: true,
        story: {
          select: {
            id: true,
            title: true,
            coverImage: true,
            author: true,
          },
        },
        chapter: {
          select: {
            id: true,
            title: true,
            chapterNumber: true,
          },
        },
      },
      orderBy: { lastReadAt: "desc" },
      take: 50,
    });

    return NextResponse.json(history);
  } catch (error) {
    console.error("History GET Error:", error);
    return NextResponse.json([], { status: 500 });
  }
}
