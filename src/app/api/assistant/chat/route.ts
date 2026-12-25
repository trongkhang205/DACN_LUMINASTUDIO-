import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { askGemini, getLastAIProviderUsed } from "@/lib/gemini";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// ═══ [V18-GĐ1] Cache danh mục truyện công khai 3 phút cho Chatbot RAG (tránh quét 45 truyện mỗi câu hỏi) ═══
const getCachedPublicCatalog = unstable_cache(
  async () => {
    const rows = await prisma.story.findMany({
      where: { isApproved: true },
      orderBy: [{ views: "desc" }, { rating: "desc" }, { createdAt: "desc" }],
      take: 60,
      select: {
        id: true,
        title: true,
        author: true,
        category: true,
        tags: true,
        description: true,
        type: true,
        coverImage: true,
        rating: true,
        views: true,
        _count: { select: { chapters: true } },
      },
    });
    return rows.map((s) => ({
      ...s,
      description: (s.description || "").replace(/\s+/g, " ").trim().slice(0, 180),
      tags: (s.tags || "").slice(0, 160),
    }));
  },
  ["global-chatbot-catalog-v18"],
  { revalidate: 180 }
);

export const dynamic = "force-dynamic";

const MAX_MESSAGE_LEN = 500;
const MAX_HISTORY_ITEMS = 6;

const ALLOWED_QUICK_PATHS = new Set([
  "/",
  "/ranking",
  "/genre/all",
  "/library",
  "/translate",
  "/studio",
  "/settings",
  "/search",
]);

function extractJsonObject(raw: string): any | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s === -1 || e === -1 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const loggedInUserId = (session?.user as any)?.id as string | undefined;
    if (!loggedInUserId && process.env.REQUIRE_AI_AUTH === "true") {
      return NextResponse.json({ message: "Vui lòng đăng nhập để trò chuyện cùng Trợ lý AI." }, { status: 401 });
    }
    const clientIp = getClientIp(req);
    const rateId = loggedInUserId || `guest:${clientIp}`;
    // [V37-H02] Siết hạn mức nghiêm ngặt theo phút & theo giờ cho khách chưa đăng nhập
    const rl = checkRateLimit(`global-advisor:${rateId}`, loggedInUserId ? 18 : 5, 60_000);
    const rlHour = loggedInUserId ? { allowed: true, retryAfterSec: 0 } : checkRateLimit(`global-advisor-hr:${clientIp}`, 20, 60 * 60_000);
    if (!rl.allowed || !rlHour.allowed) {
      const waitSec = Math.max(rl.retryAfterSec, rlHour.retryAfterSec);
      return NextResponse.json(
        { message: `Bạn hỏi Trợ lý Lumina quá nhanh. Vui lòng chờ ${waitSec} giây${loggedInUserId ? "" : " (hoặc đăng nhập để mở rộng hạn mức)"}.` },
        { status: 429, headers: { "Retry-After": String(waitSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const userMessage = typeof body?.userMessage === "string" ? body.userMessage.trim() : "";
    const currentPath = typeof body?.currentPath === "string" ? body.currentPath.trim() : "/";
    const history = Array.isArray(body?.history) ? body.history : [];

    if (!userMessage) {
      return NextResponse.json({ message: "Vui lòng nhập câu hỏi hoặc chủ đề bạn muốn tìm." }, { status: 400 });
    }
    if (userMessage.length > MAX_MESSAGE_LEN) {
      return NextResponse.json(
        { message: `Câu hỏi tối đa ${MAX_MESSAGE_LEN} ký tự.` },
        { status: 400 }
      );
    }

    // Truy vấn kho truyện THẬT trên SQL Server (ưu tiên lọc thêm theo từ khóa + gộp truyện nổi bật)
    const keywords = userMessage
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w: string) => w.length >= 2)
      .slice(0, 6);

    const allStories = await getCachedPublicCatalog().catch(() => []);

    // Chấm điểm liên quan nhanh trên bộ nhớ để chắc chắn truyện khớp từ khóa luôn nằm top đầu gửi cho Gemini
    const scored = allStories
      .map((s) => {
        const hay = `${s.title} ${s.author || ""} ${s.category || ""} ${s.tags || ""} ${s.description || ""} ${
          s.type === 1 ? "truyen tranh manga manhwa manhua comic" : "tieu thuyet novel chu audio"
        }`.toLowerCase();
        let kwScore = 0;
        for (const kw of keywords) {
          if (hay.includes(kw)) kwScore += 3;
        }
        return { story: s, kwScore };
      })
      .sort((a, b) => b.kwScore - a.kwScore || b.story.views - a.story.views)
      .slice(0, 14)
      .map((x) => x.story);

    const catalogPrompt = scored
      .map((s) => {
        const typeLabel = s.type === 1 ? "Truyện tranh" : "Tiểu thuyết";
        const desc = (s.description || "").replace(/\s+/g, " ").trim().slice(0, 140);
        return `- ID="${s.id}" | Tên: "${s.title}" | Loại: ${typeLabel} | Thể loại: ${s.category || "Chưa rõ"} | Tags: ${s.tags || ""} | Số chương: ${s._count.chapters} | Đánh giá: ${s.rating.toFixed(1)} | Mô tả: ${desc}`;
      })
      .join("\n");

    const systemPrompt = `Bạn là **Lumina AI Advisor** — trợ lý tư vấn thông minh của nền tảng đọc truyện & dịch thuật AI **Lumina Studio** (vận hành bởi Lumina AI / Cloud Fallback).
Người dùng hiện đang ở trang: "${currentPath}".

CÁC TÍNH NĂNG NỔI BẬT TRÊN LUMINA STUDIO (có thể gắn nút lối tắt khi phù hợp):
- "/translate": Lumina Dịch & Luyện Phát Âm (dịch văn bản + ảnh 11 ngôn ngữ, giải phẫu câu IPA/Romaji/Pinyin, bấm Micro chấm điểm phát âm từng từ).
- "/studio": Lumina Manga Studio (tải ảnh truyện tranh lên tự động xóa chữ giữ nền bằng LaMa GPU, chỉnh sửa từng bóng thoại và tải PNG).
- "/ranking": Bảng xếp hạng truyện đọc nhiều & đánh giá cao nhất.
- "/genre/all": Khám phá kho truyện theo thể loại.
- "/library": Tủ sách cá nhân & lịch sử đọc.

KHO TRUYỆN ĐANG CÓ THẬT TRÊN WEB (TUYỆT ĐỐI CHỈ ĐƯỢC GỢI Ý CÁC ID NẰM TRONG DANH SÁCH NÀY, CẤM BỊA TÊN TRUYỆN KHÔNG CÓ):
${catalogPrompt || "(Kho truyện hiện chưa có bộ nào được công khai)"}

YÊU CẦU TRẢ LỜI:
1. Tư vấn thông minh, thân thiện, ngắn gọn bằng tiếng Việt. Nếu người dùng hỏi gợi ý truyện (theo thể loại, tâm trạng, truyện tranh hay tiểu thuyết, có audio không...), hãy giải thích ngắn gọn vì sao các bộ đó hợp gu rồi ĐƯA ĐÚNG ID vào "recommendedStoryIds" (tối đa 4 bộ) để giao diện hiển thị thẻ truyện có link bấm đi thẳng tới trang truyện!
2. Nếu câu hỏi liên quan đến dịch thuật, học phát âm hoặc dịch ảnh truyện tranh, trả lời cách dùng và thêm lối tắt tương ứng vào "quickActions" (chỉ chọn href từ: /translate, /studio, /ranking, /genre/all, /library).
3. Nếu kho web chưa có đúng bộ họ tìm, hãy nói thật lịch sự và gợi ý bộ gần gu nhất đang có trong kho.
4. Trả về DUY NHẤT 1 đối tượng JSON hợp lệ (không bọc markdown):
{
  "reply": "Câu trả lời tư vấn thông minh bằng tiếng Việt",
  "recommendedStoryIds": ["id_truyen_1", "id_truyen_2"],
  "quickActions": [
    { "label": "Tên nút ngắn gọn", "href": "/translate" }
  ]
}`;

    const geminiHistory = history
      .slice(-MAX_HISTORY_ITEMS)
      .filter((m: any) => m && typeof m.content === "string")
      .map((m: any) => ({
        role: m.role === "user" ? "user" : "model",
        parts: [{ text: String(m.content).slice(0, 500) }],
      }));

    const conciseSystem = `Bạn là Lumina AI Advisor — trợ lý tư vấn đọc truyện & dịch thuật của Lumina Studio. Chỉ gợi ý đúng ID truyện có thật trong danh sách người dùng cung cấp và chỉ trả về DUY NHẤT 1 đối tượng JSON hợp lệ theo schema {"reply":"...","recommendedStoryIds":["..."],"quickActions":[{"label":"...","href":"/ranking"}]}.`;

    const rawAi = await askGemini(`${systemPrompt}\n\nNgười dùng hỏi: ${userMessage}`, geminiHistory, {
      systemPrompt: conciseSystem,
      targetLang: "vi",
      maxOutputTokens: 1024,
      validator: (cand) => {
        const p = extractJsonObject(cand);
        return Boolean(p && typeof p.reply === "string" && p.reply.trim().length >= 15);
      },
    });
    const parsed = extractJsonObject(rawAi);

    const reply =
      parsed && typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : rawAi.trim();

    const byId = new Map(scored.map((s) => [s.id, s]));
    const recIds: string[] = Array.isArray(parsed?.recommendedStoryIds)
      ? parsed.recommendedStoryIds.filter((id: unknown) => typeof id === "string")
      : [];

    const recommendations = [];
    for (const id of Array.from(new Set(recIds)).slice(0, 4)) {
      const s = byId.get(id);
      if (s) {
        recommendations.push({
          id: s.id,
          title: s.title,
          author: s.author || "Đang cập nhật",
          category: s.category || "Tổng hợp",
          type: s.type,
          coverImage: s.coverImage,
          rating: Number(s.rating || 4.5),
          chaptersCount: s._count.chapters,
          href: `/novel/${s.id}`,
        });
      }
    }

    const quickActions = Array.isArray(parsed?.quickActions)
      ? parsed.quickActions
          .filter(
            (a: any) =>
              a &&
              typeof a.label === "string" &&
              typeof a.href === "string" &&
              ALLOWED_QUICK_PATHS.has(a.href)
          )
          .slice(0, 3)
          .map((a: any) => ({
            label: String(a.label).trim().slice(0, 36),
            href: String(a.href),
          }))
      : [];

    return NextResponse.json({
      reply,
      recommendations,
      quickActions,
      model: getLastAIProviderUsed(),
      catalogSize: allStories.length,
    });
  } catch (error) {
    console.error("[global-advisor] Error:", error);
    return NextResponse.json(
      { message: "Trợ lý Lumina đang bận một chút. Bạn vui lòng thử lại sau ít giây nhé." },
      { status: 500 }
    );
  }
}
