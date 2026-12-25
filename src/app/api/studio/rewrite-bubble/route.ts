import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { askGemini } from "@/lib/gemini";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const RewriteSchema = z.object({
  text: z.string().trim().min(1).max(600),
  originalText: z.string().max(600).optional(),
  mode: z.enum(["shorter", "natural", "xianxia", "dramatic", "funny"]).default("natural"),
  targetLang: z.string().max(16).default("vi"),
});

const MODE_INSTRUCTIONS: Record<string, string> = {
  shorter:
    "Rút gọn thật súc tích (ngắn hơn 30-45% nhưng giữ trọn ý và cảm xúc) để chữ vừa khít bóng thoại truyện tranh.",
  natural:
    "Viết lại câu thoại tự nhiên, mượt mà như lời nhân vật truyện tranh thực thụ, dễ đọc, đúng khẩu khí.",
  xianxia:
    "Chuyển sang khẩu khí cổ trang tiên hiệp/kiếm hiệp (xưng hô tại hạ/ngươi/bổn tọa hợp cảnh, lời thoại có khí thế).",
  dramatic:
    "Tăng nhịp điệu kịch tính, mạnh mẽ, cao trào như cảnh chiến đấu hoặc đối đầu trong manhwa/shonen.",
  funny:
    "Viết lại dí dỏm, hóm hỉnh, sinh động kiểu truyện tranh hài đời thường nhưng vẫn giữ đúng ý gốc.",
};

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để dùng trợ lý viết lại lời thoại." },
        { status: 401 }
      );
    }

    const userId = (session.user as { id?: string }).id || "anon";
    const rl = checkRateLimit(`studio-rewrite:${userId}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Bạn thao tác quá nhanh, vui lòng thử lại sau ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const parsed = RewriteSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Nội dung lời thoại không hợp lệ." },
        { status: 400 }
      );
    }

    const { text, originalText, mode, targetLang } = parsed.data;
    const instruction = MODE_INSTRUCTIONS[mode] || MODE_INSTRUCTIONS.natural;

    const prompt = [
      `Bạn là biên tập viên thoại truyện tranh chuyên nghiệp.`,
      `Yêu cầu: ${instruction}`,
      `Ngôn ngữ đầu ra: ${targetLang === "vi" ? "Tiếng Việt" : targetLang}.`,
      originalText ? `Câu gốc ban đầu: "${originalText}"` : "",
      `Lời thoại hiện tại: "${text}"`,
      `CHỈ trả về đúng 1 câu thoại mới, không thêm ngoặc kép, không giải thích, không thêm tiền tố.`,
    ]
      .filter(Boolean)
      .join("\n");

    const raw = await askGemini(prompt, [], {
      temperature: 0.45,
      maxOutputTokens: 160,
      targetLang,
    });

    const cleaned = (raw || "")
      .replace(/^["'「『]+|["'」』]+$/g, "")
      .replace(/^(Lời thoại mới|Bản dịch|Kết quả)\s*:\s*/i, "")
      .trim();

    if (!cleaned) {
      return NextResponse.json(
        { success: false, message: "AI chưa trả về câu thoại hợp lệ, vui lòng thử lại." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      rewrittenText: cleaned,
      mode,
    });
  } catch (err) {
    console.error("[Studio Rewrite Bubble] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể kết nối AI viết lại lời thoại lúc này." },
      { status: 500 }
    );
  }
}
