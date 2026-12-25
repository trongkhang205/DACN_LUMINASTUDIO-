import { getChapterText } from "@/lib/chapter-translation-cache";
import { isAdmin, verifyChapterAccess } from "@/lib/auth-utils";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const storyId = searchParams.get("storyId");
    const chapterId = searchParams.get("chapterId");
    const query = (searchParams.get("q") || "").trim();

    if (chapterId) {
      const access = await verifyChapterAccess(chapterId);
      if (!access.allowed) {
        return NextResponse.json(
          { success: false, message: access.message || "Không có quyền xem chương này." },
          { status: access.reason === "NOT_FOUND" ? 404 : 403 }
        );
      }
      const chapter = await prisma.chapter.findUnique({
        where: { id: chapterId },
        select: {
          id: true,
          storyId: true,
          chapterNumber: true,
          title: true,
          story: { select: { id: true, title: true, category: true, coverImage: true, isApproved: true } },
        },
      });
      if (!chapter) {
        return NextResponse.json({ success: false, message: "Không tìm thấy chương truyện." }, { status: 404 });
      }
      if (!chapter.story.isApproved && !(await isAdmin())) {
        return NextResponse.json({ success: false, message: "Truyện chưa được duyệt công khai." }, { status: 403 });
      }
      const current = await getChapterText(chapter.id);
      const rawText = (current?.contentTranslated || current?.contentOriginal || "")
        .replace(/<[^>]+>/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

      return NextResponse.json({
        success: true,
        chapter: {
          id: chapter.id,
          storyId: chapter.storyId,
          chapterNumber: chapter.chapterNumber,
          title: chapter.title,
          story: chapter.story,
          text: rawText.slice(0, 60_000),
          fullLength: rawText.length,
        },
      });
    }

    if (storyId) {
      const story = await prisma.story.findUnique({
        where: { id: storyId },
        select: { id: true, isApproved: true },
      });
      if (!story) {
        return NextResponse.json({ success: false, message: "Không tìm thấy truyện." }, { status: 404 });
      }
      if (!story.isApproved && !(await isAdmin())) {
        return NextResponse.json({ success: false, message: "Truyện chưa được duyệt công khai." }, { status: 403 });
      }
      const chapters = await prisma.chapter.findMany({
        where: { storyId },
        orderBy: { chapterNumber: "asc" },
        take: 100,
        select: {
          id: true,
          chapterNumber: true,
          title: true,
        },
      });
      return NextResponse.json({ success: true, chapters });
    }

    const stories = await prisma.story.findMany({
      where: {
        isApproved: true,
        type: 0, // Tiểu thuyết chữ
        ...(query ? { title: { contains: query } } : {}),
      },
      orderBy: [{ views: "desc" }, { createdAt: "desc" }],
      take: 40,
      select: {
        id: true,
        title: true,
        author: true,
        category: true,
        coverImage: true,
        _count: { select: { chapters: true } },
      },
    });

    return NextResponse.json({ success: true, stories });
  } catch (err) {
    console.error("[API Studio Novels GET] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách tiểu thuyết." },
      { status: 500 }
    );
  }
}
