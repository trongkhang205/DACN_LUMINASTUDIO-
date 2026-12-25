import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { expandCharacterFromPrompt } from "@/lib/studio/comic-ai";
import { checkPromptSafety } from "@/lib/studio/styles";
import { z } from "zod";

const ExpandSchema = z.object({
  userPromptVi: z.string().trim().min(3, "Hãy nhập ít nhất 1 câu mô tả nhân vật.").max(50_000),
  artStyle: z.string().trim().default("manhwa_color"),
  storyTitle: z.string().max(240).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để dùng AI thiết kế nhân vật." },
        { status: 401 }
      );
    }

    const rl = checkRateLimit(`studio-char-expand:${userId}`, 25, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Vui lòng chờ ${rl.retryAfterSec}s rồi thử lại.` },
        { status: 429 }
      );
    }

    const parsed = ExpandSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Mô tả không hợp lệ." },
        { status: 400 }
      );
    }

    const safety = checkPromptSafety(parsed.data.userPromptVi);
    if (!safety.safe) {
      return NextResponse.json({ success: false, message: safety.reason }, { status: 400 });
    }

    const sheet = await expandCharacterFromPrompt({
      userPromptVi: parsed.data.userPromptVi,
      artStyleId: parsed.data.artStyle,
      storyTitle: parsed.data.storyTitle,
    });

    return NextResponse.json({ success: true, sheet });
  } catch (err) {
    console.error("[API Studio Character Expand] Error:", err);
    return NextResponse.json(
      { success: false, message: "AI chưa phản hồi kịp, vui lòng thử lại." },
      { status: 500 }
    );
  }
}
