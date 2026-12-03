import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { askGemini } from "@/lib/gemini";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const MAX_MESSAGE_LEN = 500;
const MAX_HISTORY_ITEMS = 6;
const MAX_HISTORY_ITEM_LEN = 600;

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ message: "Vui lòng đăng nhập để sử dụng trợ lý AI" }, { status: 401 });
    }

    const userId = (session.user as any).id || getClientIp(req);
    const rl = checkRateLimit(`ai-assistant:${userId}`, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { message: `Bạn hỏi Trợ lý AI quá nhanh. Vui lòng chờ ${rl.retryAfterSec} giây.` },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const chapterId = typeof body?.chapterId === "string" ? body.chapterId.trim() : "";
    const userMessage = typeof body?.userMessage === "string" ? body.userMessage.trim() : "";
    const history = Array.isArray(body?.history) ? body.history : [];

    if (!chapterId || !userMessage) {
      return NextResponse.json({ message: "Thiếu chapterId hoặc câu hỏi" }, { status: 400 });
    }

    if (userMessage.length > MAX_MESSAGE_LEN) {
      return NextResponse.json(
        { message: `Câu hỏi tối đa ${MAX_MESSAGE_LEN} ký tự.` },
        { status: 400 }
      );
    }

    // Tự truy vấn nội dung chương trực tiếp từ SQL Server (chống lợi dụng làm ChatGPT miễn phí)
    const chapter = await prisma.chapter.findUnique({
      where: { id: chapterId },
      select: {
        title: true,
        contentOriginal: true,
        contentTranslated: true,
        story: { select: { title: true } },
      },
    });

    if (!chapter) {
      return NextResponse.json({ message: "Không tìm thấy chương truyện này." }, { status: 404 });
    }

    const safeContent = (chapter.contentTranslated || chapter.contentOriginal || "").slice(0, 10_000);
    if (!safeContent) {
      return NextResponse.json({ message: "Chương này chưa có nội dung chữ để phân tích." }, { status: 400 });
    }

    const systemInstructions = `Bạn là trợ lý đọc truyện thông minh của LuminaNovel.
Bạn đang hỗ trợ người đọc bộ truyện "${chapter.story?.title || "Không rõ"}", chương "${chapter.title}".
Nội dung chương truyện hiện tại:
---
${safeContent}
---
Hãy chỉ trả lời các câu hỏi liên quan đến nội dung bộ truyện/chương này một cách tự nhiên, ngắn gọn, thú vị.
Nếu người dùng hỏi tình tiết ngoài chương hoặc chủ đề không liên quan tới truyện, hãy từ chối lịch sự và nhắc họ rằng bạn chỉ hỗ trợ thảo luận về chương truyện đang đọc.
Ngôn ngữ: Tiếng Việt.`;

    const geminiHistory = history
      .slice(-MAX_HISTORY_ITEMS)
      .filter((msg: any) => msg && typeof msg.content === "string")
      .map((msg: any) => ({
        role: msg.role === "user" ? "user" : "model",
        parts: [{ text: msg.content.slice(0, MAX_HISTORY_ITEM_LEN) }],
      }));

    const fullUserPrompt = `${systemInstructions}\n\nNgười dùng nói: ${userMessage}`;
    const aiMessage = await askGemini(fullUserPrompt, geminiHistory);

    return NextResponse.json({ reply: aiMessage });
  } catch (error: any) {
    console.error("AI Assistant Error:", error);
    return NextResponse.json({ message: "AI đang bận, vui lòng thử lại sau." }, { status: 500 });
  }
}
