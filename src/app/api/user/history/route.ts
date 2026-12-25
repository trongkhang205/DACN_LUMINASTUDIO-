import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const PatchProgressSchema = z.object({
  novelId: z.string().trim().min(1),
  chapterId: z.string().trim().min(1),
  position: z.number().min(0).max(1),
  anchor: z.string().trim().max(200).optional().nullable(),
  audioMs: z.number().int().min(0).max(86_400_000).optional().default(0),
  contentVersion: z.number().int().min(0).optional(),
  expectedVersion: z.number().int().min(0),
});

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

    const isAdminUser = Number((session?.user as { role?: number } | undefined)?.role || 0) >= 1;
    const validChapter = await prisma.chapter.findFirst({
      where: {
        id: chapterId,
        storyId: novelId,
        ...(isAdminUser ? {} : { story: { isApproved: true } }),
      },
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

export async function PATCH(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, code: "UNAUTHORIZED", message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const parsed = PatchProgressSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: "INVALID_PROGRESS_PAYLOAD",
          message: "Dữ liệu tiến độ đọc không hợp lệ.",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const isAdminUser = Number((session?.user as { role?: number } | undefined)?.role || 0) >= 1;
    const { novelId, chapterId, position, anchor, audioMs, contentVersion, expectedVersion } = parsed.data;
    const validChapter = await prisma.chapter.findFirst({
      where: {
        id: chapterId,
        storyId: novelId,
        ...(isAdminUser ? {} : { story: { isApproved: true } }),
      },
      select: { id: true },
    });
    if (!validChapter) {
      return NextResponse.json(
        { success: false, code: "CHAPTER_NOT_IN_STORY", message: "Chương không thuộc truyện này." },
        { status: 404 }
      );
    }

    const resolvedContentVersion = contentVersion ?? 0;
    const now = new Date();
    const existing = await prisma.readingHistory.findUnique({
      where: { userId_storyId: { userId, storyId: novelId } },
    });

    if (!existing) {
      if (expectedVersion !== 0) {
        return NextResponse.json(
          {
            success: false,
            code: "PROGRESS_VERSION_CONFLICT",
            message: "Tiến độ chưa khởi tạo trên máy chủ.",
            latest: null,
          },
          { status: 409 }
        );
      }
      try {
        const created = await prisma.readingHistory.create({
          data: {
            userId,
            storyId: novelId,
            chapterId,
            scrollPosition: position,
            progressAnchor: anchor ?? null,
            audioPositionMs: audioMs,
            contentVersion: resolvedContentVersion,
            progressVersion: 1,
            lastReadAt: now,
          },
        });
        return NextResponse.json({ success: true, progress: created });
      } catch (createErr: unknown) {
        if ((createErr as { code?: string })?.code === "P2002") {
          const latest = await prisma.readingHistory.findUnique({
            where: { userId_storyId: { userId, storyId: novelId } },
          });
          return NextResponse.json(
            {
              success: false,
              code: "PROGRESS_VERSION_CONFLICT",
              message: "Tiến độ vừa được khởi tạo đồng thời từ thiết bị khác.",
              latest,
            },
            { status: 409 }
          );
        }
        throw createErr;
      }
    }

    if (existing.progressVersion !== expectedVersion) {
      return NextResponse.json(
        {
          success: false,
          code: "PROGRESS_VERSION_CONFLICT",
          message: "Tiến độ đã được cập nhật từ thiết bị khác.",
          latest: existing,
        },
        { status: 409 }
      );
    }

    const updated = await prisma.readingHistory.updateMany({
      where: {
        userId,
        storyId: novelId,
        progressVersion: expectedVersion,
      },
      data: {
        chapterId,
        scrollPosition: position,
        progressAnchor: anchor ?? null,
        audioPositionMs: audioMs,
        contentVersion: resolvedContentVersion,
        progressVersion: expectedVersion + 1,
        lastReadAt: now,
      },
    });

    if (updated.count === 0) {
      const latest = await prisma.readingHistory.findUnique({
        where: { userId_storyId: { userId, storyId: novelId } },
      });
      return NextResponse.json(
        {
          success: false,
          code: "PROGRESS_VERSION_CONFLICT",
          message: "Tiến độ vừa thay đổi đồng thời từ thiết bị khác.",
          latest,
        },
        { status: 409 }
      );
    }

    const fresh = await prisma.readingHistory.findUnique({
      where: { userId_storyId: { userId, storyId: novelId } },
    });
    return NextResponse.json({ success: true, progress: fresh });
  } catch (error) {
    console.error("History PATCH Error:", error);
    return NextResponse.json({ success: false, code: "INTERNAL_ERROR", message: "Lỗi hệ thống" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) return NextResponse.json([], { status: 401 });

    const isAdminUser = Number((session?.user as { role?: number } | undefined)?.role || 0) >= 1;
    const { searchParams } = new URL(req.url);
    const novelId = searchParams.get("novelId")?.trim();
    if (novelId) {
      const progress = isAdminUser
        ? await prisma.readingHistory.findUnique({
            where: { userId_storyId: { userId, storyId: novelId } },
          })
        : await prisma.readingHistory.findFirst({
            where: { userId, storyId: novelId, story: { isApproved: true } },
          });
      return NextResponse.json({ success: true, progress });
    }

    const history = await prisma.readingHistory.findMany({
      where: {
        userId,
        ...(isAdminUser ? {} : { story: { isApproved: true } }),
      },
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

export async function DELETE(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const storyId = searchParams.get("storyId")?.trim() || "";
    if (!storyId) {
      return NextResponse.json({ message: "Thiếu storyId" }, { status: 400 });
    }

    await prisma.readingHistory.deleteMany({
      where: { userId, storyId },
    });

    return NextResponse.json({ success: true, storyId });
  } catch (error) {
    console.error("History DELETE Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}
