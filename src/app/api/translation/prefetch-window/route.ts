import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { SlidingPrefetchManager, isValidPrefetchLang } from "@/services/SlidingPrefetchManager";

// ═══ [V22-SlidingPrefetch] API kích hoạt cửa sổ trượt dịch ngầm 3 chương kế tiếp (N+1..N+3) ═══

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

async function getReader(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user as {id?:string;role?:number} | undefined;
  return {
    requesterKey: user?.id ? `u:${user.id}` : `ip:${getClientIp(req)}`,
    isAdmin: Number(user?.role ?? 0) >= 1,
    allowMangaGpu: Boolean(user?.id),
  };
}

export async function DELETE(req: Request) {
  const {requesterKey} = await getReader(req);
  if (!checkRateLimit(`prefetch-cancel:${requesterKey}`, 60, 60_000).allowed) {
    return NextResponse.json({success:false}, {status:429});
  }
  const body = await req.json().catch(() => null);
  if (!validId(body?.readerId) || !validId(body?.requestId)) {
    return NextResponse.json({success:false}, {status:400});
  }
  SlidingPrefetchManager.cancelWindow(`${requesterKey}:${body.readerId}`, body.requestId);
  return NextResponse.json({success:true, requestId:body.requestId});
}

export async function POST(req: Request) {
  try {
    const {requesterKey,isAdmin,allowMangaGpu} = await getReader(req);

    const rl = checkRateLimit(`prefetch-window:${requesterKey}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: "Too many prefetch requests" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const storyId = typeof body?.storyId === "string" ? body.storyId.trim() : "";
    const currentChapterId = typeof body?.currentChapterId === "string" ? body.currentChapterId.trim() : "";
    const targetLang = typeof body?.targetLang === "string" ? body.targetLang.trim() : "";
    const windowSize = Number(body?.windowSize) > 0 ? Math.min(3, Math.floor(Number(body.windowSize))) : 3;

    const {readerId,requestId} = body ?? {};
    const scoped = readerId !== undefined || requestId !== undefined;
    if (!storyId || !currentChapterId || !targetLang || !isValidPrefetchLang(targetLang) ||
        (scoped && (!validId(readerId) || !validId(requestId)))) {
      return NextResponse.json({ success: false, message: "Thiếu hoặc sai tham số prefetch." }, { status: 400 });
    }

    const res = await SlidingPrefetchManager.scheduleWindow({
      requesterKey: scoped ? `${requesterKey}:${readerId}` : requesterKey,
      requestId,
      storyId,
      currentChapterId,
      targetLang,
      windowSize,
      allowMangaGpu,
      isAdmin,
    });

    if (res.skippedReason === "story_not_approved") {
      return NextResponse.json(
        { success: false, message: "Truyện chưa được duyệt, không thể dịch đón đầu." },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        requestId,
        storyType: res.storyType,
        scheduledCount: res.scheduledIds.length,
        scheduledIds: res.scheduledIds,
        ...(res.skippedReason ? { skippedReason: res.skippedReason } : {}),
      },
      { status: 202 }
    );
  } catch (err: any) {
    console.error("[POST /api/translation/prefetch-window] Error:", err?.message);
    return NextResponse.json({ success: false, message: "Không thể lên lịch dịch đón đầu." }, { status: 500 });
  }
}
