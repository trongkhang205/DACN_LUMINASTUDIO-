import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { askGemini } from "@/lib/gemini";
import { checkRateLimit } from "@/lib/rate-limit";
import { checkPromptSafety } from "@/lib/studio/styles";
import { extractJsonObject } from "@/lib/studio/comic-ai";
import { extractVoicePronounBible, formatVoiceBibleForPrompt } from "@/lib/studio/mangaka-director";
import { z } from "zod";

const WriteNovelSchema = z.object({
  mode: z.enum(["ai_generate", "manual_save"]).default("ai_generate"),
  projectId: z.string().optional(),
  chapterId: z.string().optional(),
  projectTitle: z.string().trim().max(200).optional(),
  genre: z.string().trim().max(120).default("Tiên Hiệp / Kiếm Hiệp"),
  chapterTitle: z.string().trim().max(200).optional(),
  promptVi: z.string().trim().max(50_000).optional(),
  manualContent: z.string().max(500_000).optional(),
  authorLocks: z.string().max(3500).optional(),
  chapterNumber: z.number().int().min(1).max(500).optional(),
});

function countWords(text: string): number {
  return (text || "").trim().split(/\s+/).filter(Boolean).length;
}

/**
 * POST /api/studio/novels/write
 * Sáng tác Truyện Chữ Tự Làm bằng model cục bộ lumina-story:4b (từ 1 câu Prompt hoặc tiếp nối chương trước)
 * hoặc lưu bản tự viết/chỉnh sửa thủ công vào bảng StudioNovelChapter.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để sáng tác truyện chữ." },
        { status: 401 }
      );
    }

    const rl = checkRateLimit(`studio-novel-write:${userId}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Thao tác quá nhanh, vui lòng chờ ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const parsed = WriteNovelSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu sáng tác truyện chữ chưa hợp lệ." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const textToCheck = `${body.projectTitle || ""} ${body.promptVi || ""} ${body.manualContent || ""}`;
    const safety = checkPromptSafety(textToCheck + " " + (body.authorLocks ?? ""));
    if (!safety.safe) {
      return NextResponse.json({ success: false, message: safety.reason }, { status: 400 });
    }

    // Tìm hoặc tự tạo dự án Truyện Chữ (workType = NOVEL_ORIGINAL)
    let project = body.projectId
      ? await prisma.studioProject.findUnique({
          where: { id: body.projectId },
          include: {
            characters: { take: 6 },
            novelChapters: { where:{userId,chapterNumber:body.chapterNumber ? {lt:body.chapterNumber}:undefined}, orderBy: { chapterNumber: "desc" }, take: 5 },
          },
        })
      : null;

    if ((body.projectId && !project) || (body.chapterId && (!project || body.mode!=="manual_save"))) {
      return NextResponse.json({success:false,message:"Đích đã thay đổi. Hãy chọn lại tác phẩm và chương."},{status:409});
    }
    if (project && project.userId !== userId) {
      return NextResponse.json({ success: false, message: "Bạn không sở hữu bộ truyện này." }, { status: 403 });
    }

    // Chế độ 1: Lưu nội dung tự viết / chỉnh sửa thủ công
    if (body.mode === "manual_save") {
      const cleanContent = (body.manualContent || "").trim();
      if (cleanContent.length < 20) {
        return NextResponse.json(
          { success: false, message: "Nội dung chương cần ít nhất 20 ký tự để lưu." },
          { status: 400 }
        );
      }

      if (!project) {
        project = await prisma.studioProject.create({
          data: {
            userId,
            title: body.projectTitle?.trim() || body.chapterTitle?.trim() || "Truyện Chữ Tự Sáng Tác",
            description: `Thể loại: ${body.genre}`,
            workType: "NOVEL_ORIGINAL",
            sourceType: "MANUAL",
            artStyle: "manhua_xianxia",
          },
          include: {
            characters: { take: 6 },
            novelChapters: { orderBy: { chapterNumber: "desc" }, take: 3 },
          },
        });
      }

      if (body.chapterId) {
        const existing = await prisma.studioNovelChapter.findUnique({ where: { id: body.chapterId } });
        if (existing && existing.userId === userId && existing.projectId === project.id) {
          const updated = await prisma.studioNovelChapter.update({
            where: { id: existing.id },
            data: {
              title: body.chapterTitle?.trim() || existing.title,
              content: cleanContent,
              summaryVi: cleanContent.slice(0, 240),
              wordCount: countWords(cleanContent),
            },
          });
          return NextResponse.json({ success: true, project, chapter: updated });
        }
        return NextResponse.json({success:false,message:"Chương không thuộc tác phẩm. Giữ lại bản nháp."},{status:409});
      }

      const nextNum = body.chapterNumber || ((project.novelChapters[0]?.chapterNumber || 0) + 1);
      const created = await prisma.studioNovelChapter.create({
        data: {
          projectId: project.id,
          userId,
          chapterNumber: nextNum,
          title: body.chapterTitle?.trim() || `Chương ${nextNum}`,
          promptVi: body.promptVi || null,
          content: cleanContent,
          summaryVi: cleanContent.slice(0, 240),
          wordCount: countWords(cleanContent),
        },
      });
      return NextResponse.json({ success: true, project, chapter: created }, { status: 201 });
    }

    // Chế độ 2: AI lumina-story:4b sáng tác chương truyện chữ hoàn chỉnh từ 1 câu Prompt!
    const idea = (body.promptVi || "").trim();
    if (idea.length < 6) {
      return NextResponse.json(
        { success: false, message: "Hãy nhập ít nhất 1 câu ý tưởng (tối thiểu 6 ký tự) để AI sáng tác." },
        { status: 400 }
      );
    }

    const nextChapterNum =
      body.chapterNumber || (project ? (project.novelChapters[0]?.chapterNumber || 0) + 1 : 1);
    const rollingHistoryLines = (project?.novelChapters || [])
      .slice()
      .reverse()
      .map((c) => `- Chương ${c.chapterNumber} (${c.title}): ${(c.summaryVi || c.content.slice(0, 180)).slice(0, 220)}`)
      .join("\n");
    const lastChapterTail = project?.novelChapters?.[0]?.content
      ? project.novelChapters[0].content.slice(-380).trim()
      : "";
    const prevSummary = rollingHistoryLines;
    const voiceBible = extractVoicePronounBible(
      `${project?.description || ""}\n${idea}`,
      project?.characters || []
    );
    const voiceBlock = formatVoiceBibleForPrompt(voiceBible);
    const castBlock =
      project && project.characters.length > 0
        ? `NHÂN VẬT ĐÃ CÓ TRONG VŨ TRỤ NÀY:\n${project.characters
            .map((c) => `- [${c.id}] ${c.name}${c.alias ? ` (${c.alias})` : ""}: ${c.personality || c.userPromptVi.slice(0, 100)}`)
            .join("\n")}`
        : "";

    const prompt = [
      `Bạn là nhà văn tiểu thuyết mạng tiếng Việt bậc thầy (Lumina Mangaka Story Writer).`,
      `Nhiệm vụ: Sáng tác một chương tiểu thuyết hấp dẫn, giàu nhịp thở điện ảnh, đối thoại tung–hứng tự nhiên có chiều sâu tâm lý và có cao trào kết chương gợi mở.`,
      `Thể loại: ${body.genre}.`,
      project ? `Tên bộ truyện: "${project.title}"` : body.projectTitle ? `Tên bộ truyện: "${body.projectTitle}"` : "",
      `Số chương: Chương ${nextChapterNum}.`,
      prevSummary ? `SỔ DIỄN BIẾN CÁC CHƯƠNG TRƯỚC (BẮT BUỘC NỐI MẠCH, KHÔNG LẶP LẠI):\n${prevSummary}` : "",
      lastChapterTail ? `ĐOẠN KẾT CHƯƠNG LIỀN TRƯỚC (HÃY VIẾT NỐI TIẾP MƯỢT MÀ TỪ ĐÂY):\n"${lastChapterTail}"` : "",
      body.authorLocks && "Dữ kiện tác giả khóa, ưu tiên hơn tóm tắt: "+body.authorLocks,
      voiceBlock,
      castBlock,
      `Ý tưởng / Diễn biến người đọc muốn viết: "${idea}"`,
      ``,
      `QUY TẮC BẮT BUỘC:`,
      `1. Viết 100% bằng tiếng Việt mượt mà, tuyệt đối không lẫn chữ Hán hay tiếng Anh.`,
      `2. Giữ ĐÚNG xưng hô & khẩu khí nhân vật, đối thoại tự nhiên có phản hồi qua lại (KHÔNG cục cục, KHÔNG hô hào sáo rỗng). Trong cảnh chiến đấu miêu tả rõ nhịp thở, trọng lượng đòn đánh và dấu vết cơ thể.`,
      `3. Độ dài khoảng 550–900 từ, chia nhiều đoạn ngắn dễ đọc trên web và dễ chuyển thể thành truyện tranh.`,
      `4. KHÔNG bọc JSON, KHÔNG dùng markdown \`\`\`. Trả về ĐÚNG 4 dòng tiêu đề sau rồi đến nội dung truyện thuần:`,
      `TITLE: <Tên bộ truyện cuốn hút>`,
      `CHAPTER: <Tiêu đề Chương ${nextChapterNum} ấn tượng, không lặp chữ "Chương ${nextChapterNum}:">`,
      `SUMMARY: <Tóm tắt 2 câu ngắn gọn diễn biến & trạng thái kết chương này để nối sang chương sau>`,
      `---CONTENT---`,
      `<Nội dung đầy đủ của chương truyện, các đoạn cách nhau bằng dòng trống>`,
    ]
      .filter(Boolean)
      .join("\n");

    const raw = await askGemini(prompt, [], {
      temperature: 0.65,
      maxOutputTokens: 2400,
      targetLang: "vi",
      priorityOverride: "cloud_first",
      cloudBudgetMs: 8_000,
    });

    const cleanedRaw = raw.replace(/```(?:json|markdown|text)?/gi, "").replace(/```/g, "").trim();
    const parsedJson = extractJsonObject(cleanedRaw);

    let extractedProjectTitle = "";
    let extractedChapterTitle = "";
    let extractedSummary = "";
    let extractedContent = "";

    if (parsedJson && typeof parsedJson.content === "string" && parsedJson.content.trim().length > 60) {
      extractedProjectTitle = typeof parsedJson.projectTitle === "string" ? parsedJson.projectTitle.trim() : "";
      extractedChapterTitle = typeof parsedJson.chapterTitle === "string" ? parsedJson.chapterTitle.trim() : "";
      extractedSummary = typeof parsedJson.summaryVi === "string" ? parsedJson.summaryVi.trim() : "";
      extractedContent = parsedJson.content.replace(/\\n/g, "\n").trim();
    } else if (/---CONTENT---/i.test(cleanedRaw)) {
      const [metaPart, ...contentParts] = cleanedRaw.split(/---CONTENT---/i);
      const titleMatch = metaPart.match(/^TITLE\s*:\s*(.+)$/im);
      const chapMatch = metaPart.match(/^CHAPTER\s*:\s*(.+)$/im);
      const sumMatch = metaPart.match(/^SUMMARY\s*:\s*(.+)$/im);
      extractedProjectTitle = titleMatch ? titleMatch[1].trim() : "";
      extractedChapterTitle = chapMatch ? chapMatch[1].trim() : "";
      extractedSummary = sumMatch ? sumMatch[1].trim() : "";
      extractedContent = contentParts.join("\n").trim();
    } else if (/^\s*\{[\s\S]*"content"\s*:/i.test(cleanedRaw)) {
      // Dự phòng nếu LLM vẫn trả JSON nhưng có dấu ngoặc kép chưa escape bên trong lời thoại
      const pTitleM = cleanedRaw.match(/"projectTitle"\s*:\s*"([^"]+)"/i);
      const cTitleM = cleanedRaw.match(/"chapterTitle"\s*:\s*"([^"]+)"/i);
      const sumM = cleanedRaw.match(/"summaryVi"\s*:\s*"([^"]+)"/i);
      const contentIdx = cleanedRaw.search(/"content"\s*:\s*"/i);
      extractedProjectTitle = pTitleM ? pTitleM[1].trim() : "";
      extractedChapterTitle = cTitleM ? cTitleM[1].trim() : "";
      extractedSummary = sumM ? sumM[1].trim() : "";
      if (contentIdx >= 0) {
        const afterKey = cleanedRaw.slice(contentIdx).replace(/^"content"\s*:\s*"/i, "");
        extractedContent = afterKey
          .replace(/"\s*\}\s*$/, "")
          .replace(/\\n/g, "\n")
          .replace(/\\"/g, '"')
          .trim();
      }
    } else {
      extractedContent = cleanedRaw;
    }

    const genProjectTitle =
      body.projectTitle?.trim() ||
      extractedProjectTitle ||
      `Truyện: ${idea.slice(0, 56)}`;
    const genChapterTitle =
      body.chapterTitle?.trim() ||
      extractedChapterTitle.replace(/^Chương\s*\d+\s*[:.-]\s*/i, "").trim() ||
      `Chương ${nextChapterNum}`;
    const genContent = extractedContent.replace(/\\n/g, "\n").trim();
    const genSummary = extractedSummary || genContent.slice(0, 240);

    if (genContent.length < 40) {
      return NextResponse.json(
        { success: false, message: "AI chưa sinh đủ nội dung chương, vui lòng thử lại." },
        { status: 502 }
      );
    }

    if (!project) {
      project = await prisma.studioProject.create({
        data: {
          userId,
          title: genProjectTitle.slice(0, 120),
          description: `${body.genre} • Sáng tác từ Prompt bởi lumina-story:4b`,
          workType: "NOVEL_ORIGINAL",
          sourceType: "PROMPT",
          artStyle: "manhua_xianxia",
        },
        include: {
          characters: { take: 6 },
          novelChapters: { orderBy: { chapterNumber: "desc" }, take: 3 },
        },
      });
    }

    const chapter = await prisma.studioNovelChapter.create({
      data: {
        projectId: project.id,
        userId,
        chapterNumber: nextChapterNum,
        title: genChapterTitle.slice(0, 140),
        promptVi: idea,
        content: genContent,
        summaryVi: genSummary.slice(0, 600),
        wordCount: countWords(genContent),
      },
    });

    return NextResponse.json(
      {
        success: true,
        project,
        chapter,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[API Studio Novel Write] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Lỗi máy chủ khi sáng tác truyện chữ.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }
    const { searchParams } = new URL(req.url);
    const chapterId = searchParams.get("chapterId");
    if (!chapterId) {
      return NextResponse.json({ success: false, message: "Thiếu chapterId." }, { status: 400 });
    }
    const existing = await prisma.studioNovelChapter.findUnique({ where: { id: chapterId } });
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ success: false, message: "Không tìm thấy chương." }, { status: 404 });
    }
    await prisma.studioNovelChapter.delete({ where: { id: chapterId } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[API Studio Novel Delete] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể xóa chương." }, { status: 500 });
  }
}
