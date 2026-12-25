import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  acquireGpuFocus,
  getGpuFocusStatus,
  releaseBackgroundMangaVram,
  releaseGpuFocus,
  renewGpuFocus,
} from "@/lib/studio/gpu-focus";
import { z } from "zod";

const GpuFocusActionSchema = z.object({
  action: z.enum(["acquire", "renew", "release"]),
  label: z.string().trim().max(120).optional(),
  ttlSec: z.number().int().min(20).max(300).optional(),
});

export async function GET() {
  return NextResponse.json({
    success: true,
    focus: getGpuFocusStatus(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { id?: string; name?: string; role?: number } | undefined;
    if (!user?.id) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để điều khiển Chế độ Tập trung GPU." },
        { status: 401 }
      );
    }

    const parsed = GpuFocusActionSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Tham số Chế độ Tập trung GPU chưa hợp lệ." },
        { status: 400 }
      );
    }

    const { action, label, ttlSec } = parsed.data;
    const isAdmin = Number(user.role || 0) >= 1;
    const ttlMs = ttlSec ? ttlSec * 1000 : undefined;

    if (action === "acquire") {
      const res = acquireGpuFocus({
        userId: user.id,
        username: user.name || "Creator",
        label,
        ttlMs,
        forceAdmin: isAdmin,
      });
      if (!res.ok) {
        return NextResponse.json(
          { success: false, message: res.message, focus: res.status },
          { status: 409 }
        );
      }
      // Chủ động xả VRAM nhàn rỗi của ai-service (:8001) để dồn 100% 8GB VRAM cho phiên sáng tác
      const mangaVramReleased = await releaseBackgroundMangaVram();
      return NextResponse.json({
        success: true,
        focus: res.status,
        mangaVramReleased,
        message: res.message,
      });
    }

    if (action === "renew") {
      const res = renewGpuFocus({ userId: user.id, ttlMs });
      return NextResponse.json({
        success: res.ok,
        focus: res.status,
      });
    }

    const rel = releaseGpuFocus({ userId: user.id, forceAdmin: isAdmin });
    return NextResponse.json(
      {
        success: rel.ok,
        focus: rel.status,
        message: rel.message,
      },
      { status: rel.ok ? 200 : 403 }
    );
  } catch (err) {
    console.error("[API Studio GPU Focus] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật trạng thái Chế độ Tập trung GPU." },
      { status: 500 }
    );
  }
}
