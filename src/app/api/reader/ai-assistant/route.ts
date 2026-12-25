import { getChapterText } from "@/lib/chapter-translation-cache";
import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { askGemini, getLastAIProviderUsed } from "@/lib/gemini";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { readChapterCacheIndexAsync } from "@/lib/manga-chapter-cache";
import fs from "fs";
import path from "path";

// ═══ [V18-GĐ1] Cache danh sách truyện gợi ý 3 phút (tránh truy vấn DB lặp lại mỗi câu hỏi trong trình đọc) ═══
const getCachedSimilarPool = unstable_cache(
  async () =>
    prisma.story.findMany({
      where: { isApproved: true },
      orderBy: [{ views: "desc" }, { rating: "desc" }],
      take: 24,
      select: {
        id: true,
        title: true,
        author: true,
        category: true,
        tags: true,
        type: true,
        coverImage: true,
        rating: true,
        _count: { select: { chapters: true } },
      },
    }),
  ["reader-similar-pool-v18"],
  { revalidate: 180 }
);

const MAX_MESSAGE_LEN = 500;
const MAX_HISTORY_ITEMS = 6;
const MAX_HISTORY_ITEM_LEN = 600;

export interface RecommendedStoryCard {
  id: string;
  title: string;
  author: string;
  category: string;
  type: number;
  coverImage: string | null;
  rating: number;
  chaptersCount: number;
  href: string;
}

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
      return NextResponse.json({ message: "Vui lòng đăng nhập để dùng Trợ lý đọc truyện AI." }, { status: 401 });
    }
    const clientIp = getClientIp(req);
    const rateId = loggedInUserId || `guest:${clientIp}`;
    const rl = checkRateLimit(`ai-assistant:${rateId}`, loggedInUserId ? 15 : 5, 60_000);
    const rlHour = loggedInUserId ? { allowed: true, retryAfterSec: 0 } : checkRateLimit(`ai-assistant-hr:${clientIp}`, 20, 60 * 60_000);
    if (!rl.allowed || !rlHour.allowed) {
      const waitSec = Math.max(rl.retryAfterSec, rlHour.retryAfterSec);
      return NextResponse.json(
        { message: `Bạn hỏi Trợ lý AI quá nhanh. Vui lòng chờ ${waitSec} giây${loggedInUserId ? "" : " (hoặc đăng nhập để mở rộng hạn mức)"}.` },
        { status: 429, headers: { "Retry-After": String(waitSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const chapterId = typeof body?.chapterId === "string" ? body.chapterId.trim() : "";
    const userMessage = typeof body?.userMessage === "string" ? body.userMessage.trim() : "";
    const history = Array.isArray(body?.history) ? body.history : [];
    const clientMangaContext =
      typeof body?.mangaDialogueContext === "string"
        ? body.mangaDialogueContext.trim().slice(0, 8000)
        : "";

    if (!chapterId || !userMessage) {
      return NextResponse.json({ message: "Thiếu chapterId hoặc câu hỏi" }, { status: 400 });
    }

    if (userMessage.length > MAX_MESSAGE_LEN) {
      return NextResponse.json(
        { message: `Câu hỏi tối đa ${MAX_MESSAGE_LEN} ký tự.` },
        { status: 400 }
      );
    }

    const [chapter, similarPool] = await Promise.all([
      prisma.chapter.findUnique({
        where: { id: chapterId },
        select: {
          id: true,
          title: true,
          chapterNumber: true,
          story: {
            select: {
              id: true,
              title: true,
              author: true,
              category: true,
              tags: true,
              description: true,
              type: true,
              isApproved: true,
            },
          },
          images: { select: { id: true }, take: 5 },
        },
      }),
      getCachedSimilarPool().catch(() => []),
    ]);

    const isAdmin = Number((session?.user as any)?.role || 0) >= 1;
    if (!chapter || (!chapter.story?.isApproved && !isAdmin)) {
      return NextResponse.json({ message: "Không tìm thấy chương truyện này." }, { status: 404 });
    }

    const current = await getChapterText(chapter.id);
    const isManga = chapter.story?.type === 1 || (chapter.images && chapter.images.length > 0 && !current?.contentOriginal);
    let safeContent = (current?.contentTranslated || current?.contentOriginal || "").trim().slice(0, 10_000);

    // [V18-GĐ1] Gộp truy vấn Manga Job COMPLETED + đọc cache bất đồng bộ fs.promises (0 chặn event-loop)
    if (isManga && !safeContent) {
      const mangaLines: string[] = [];

      if (clientMangaContext) {
        mangaLines.push(clientMangaContext);
      } else {
        try {
          const latestJob = await prisma.mangaTranslationJob.findFirst({
            where: { chapterId: chapter.id, status: "COMPLETED" },
            orderBy: { updatedAt: "desc" },
            include: {
              pageResults: {
                orderBy: { pageIndex: "asc" },
                take: 30,
                select: { pageIndex: true, bubblesData: true },
              },
            },
          });
          for (const p of latestJob?.pageResults || []) {
            if (!p.bubblesData) continue;
            try {
              const arr = JSON.parse(p.bubblesData);
              if (!Array.isArray(arr)) continue;
              const texts = arr
                .map((b: any) =>
                  String(
                    b?.translatedText || b?.textTranslated || b?.originalText || b?.textOriginal || ""
                  ).trim()
                )
                .filter(Boolean);
              if (texts.length > 0) {
                mangaLines.push(`[Trang ${p.pageIndex + 1}]: ${texts.join(" | ")}`);
              }
            } catch {}
          }
        } catch {}
      }

      if (mangaLines.length === 0) {
        try {
          const idxMap = await readChapterCacheIndexAsync(chapter.id);
          const prefLangs = ["vi", ...Object.keys(idxMap).filter((l) => l !== "vi")];
          for (const lang of prefLangs) {
            const pageMap = idxMap[lang];
            if (!pageMap) continue;
            const sortedPageNums = Object.keys(pageMap)
              .map((k) => Number(k))
              .filter((n) => Number.isInteger(n))
              .sort((a, b) => a - b)
              .slice(0, 25);
            const pageReads = await Promise.all(
              sortedPageNums.map(async (pNum) => {
                const url = pageMap[pNum];
                const m = typeof url === "string" ? url.match(/\/manga\/cache\/([^/]+)\//) : null;
                if (!m) return null;
                const langJson = path.join(
                  process.cwd(),
                  "public",
                  "uploads",
                  "manga",
                  "cache",
                  m[1],
                  `lang_${lang}.json`
                );
                try {
                  const rawJson = await fs.promises.readFile(langJson, "utf-8");
                  const parsedPage = JSON.parse(rawJson);
                  const arr = Array.isArray(parsedPage?.bubbles) ? parsedPage.bubbles : [];
                  const texts = arr
                    .map((b: any) => String(b?.translatedText || b?.originalText || "").trim())
                    .filter(Boolean);
                  return texts.length > 0 ? `[Trang ${pNum + 1}]: ${texts.join(" | ")}` : null;
                } catch {
                  return null;
                }
              })
            );
            for (const line of pageReads) {
              if (line) mangaLines.push(line);
            }
            if (mangaLines.length > 0) break;
          }
        } catch {}
      }

      if (mangaLines.length > 0) {
        safeContent = mangaLines.join("\n").slice(0, 9000);
      } else {
        safeContent = `(Chương truyện tranh này chưa được quét lời thoại AI. Thông tin bộ truyện: Tên "${chapter.story?.title || ""}", Thể loại "${chapter.story?.category || ""}", Mô tả: "${(chapter.story?.description || "").slice(0, 1200)}". Hãy giải thích dựa trên thông tin bộ truyện và nhắc nhẹ người đọc có thể bấm nút Dịch AI trên thanh công cụ để Trợ lý đọc trọn lời thoại các khung tranh!)`;
      }
    }

    const similarStoriesRaw = similarPool
      .filter((s) => s.id !== (chapter.story?.id || ""))
      .slice(0, 8);

    const catalogLines = similarStoriesRaw
      .map(
        (s) =>
          `- ID="${s.id}" | "${s.title}" | Loại: ${s.type === 1 ? "Truyện tranh" : "Tiểu thuyết"} | Thể loại: ${s.category || "Chưa rõ"} | Tags: ${s.tags || ""}`
      )
      .join("\n");

    const systemInstructions = `Bạn là Trợ lý AI thông minh của Lumina Studio (Lumina AI / Cloud Fallback).
Bạn đang đồng hành cùng người đọc bộ ${isManga ? "Truyện tranh" : "Tiểu thuyết"} "${chapter.story?.title || "Không rõ"}" (${chapter.story?.category || ""}), chương "${chapter.title}".

Nội dung / Lời thoại chương hiện tại:
---
${safeContent.slice(0, 3200)}
---

Kho truyện khác ĐANG CÓ THẬT trên web (chỉ dùng khi người đọc nhờ gợi ý truyện tương tự hoặc hỏi xem thêm bộ khác):
${catalogLines || "(Chưa có)"}

QUY TẮC TRẢ LỜI:
1. Trả lời bằng tiếng Việt tự nhiên, thông minh, súc tích, dễ đọc (dùng gạch đầu dòng gọn nếu liệt kê).
2. Chỉ sử dụng đúng thông tin chương đang đọc; không bịa đặt tình tiết.
3. Nếu người dùng nhờ gợi ý truyện khác/tương tự, chọn 1-3 ID thật từ kho truyện trên đưa vào "recommendedStoryIds". Nếu chỉ hỏi về chương hiện tại thì để "recommendedStoryIds": [].
4. Trả về DUY NHẤT JSON hợp lệ (không bọc markdown):
{
  "reply": "Nội dung trả lời chi tiết cho người đọc",
  "recommendedStoryIds": []
}`;

    const geminiHistory = history
      .slice(-MAX_HISTORY_ITEMS)
      .filter((msg: any) => msg && typeof msg.content === "string")
      .map((msg: any) => ({
        role: msg.role === "user" ? "user" : "model",
        parts: [{ text: msg.content.slice(0, MAX_HISTORY_ITEM_LEN) }],
      }));

    const conciseReaderSystem = `Bạn là Trợ lý Đọc Truyện AI của Lumina Studio. Chỉ bám sát nội dung chương truyện được cung cấp, trả lời bằng Tiếng Việt súc tích và trả về DUY NHẤT 1 đối tượng JSON hợp lệ theo schema {"reply":"...","recommendedStoryIds":[]}.`;
    const fullUserPrompt = `${systemInstructions}\n\nNgười đọc hỏi: ${userMessage}`;
    const rawAi = await askGemini(fullUserPrompt, geminiHistory, {
      systemPrompt: conciseReaderSystem,
      targetLang: "vi",
      maxOutputTokens: 750,
      validator: (cand) => {
        const p = extractJsonObject(cand);
        if (p && typeof p.reply === "string" && p.reply.trim().length >= 15) return true;
        // Chấp nhận văn bản tiếng Việt rõ ràng khi mô hình trả trực tiếp thay vì bọc JSON (tránh rơi sang loop timeout Cloud)
        return cand.trim().length >= 25 && !cand.trim().startsWith("{");
      },
    });
    const parsed = extractJsonObject(rawAi);

    const replyText =
      parsed && typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : rawAi.trim();

    const recIds: string[] = Array.isArray(parsed?.recommendedStoryIds)
      ? parsed.recommendedStoryIds.filter((id: unknown) => typeof id === "string")
      : [];

    const storyById = new Map(similarStoriesRaw.map((s) => [s.id, s]));
    const recommendations: RecommendedStoryCard[] = [];
    for (const id of recIds.slice(0, 3)) {
      const s = storyById.get(id);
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

    return NextResponse.json({
      reply: replyText,
      recommendations,
      model: getLastAIProviderUsed(),
      mode: isManga ? "manga" : "novel",
    });
  } catch (error: any) {
    console.error("AI Assistant Error:", error);
    return NextResponse.json({ message: "Trợ lý AI đang bận, vui lòng thử lại sau ít giây." }, { status: 500 });
  }
}
