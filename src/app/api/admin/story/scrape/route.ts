import { NextResponse } from 'next/server';
import { scrapeStory, analyzeAndOptimizeStory, ScraperBlockedError } from '@/lib/scraper';
import { isSafeExternalUrl } from '@/lib/url-security';
import { prisma } from '@/lib/prisma';
import { adminGuard } from '@/lib/auth-utils';

export async function POST(req: Request) {
  try {
    const denied = await adminGuard();
    if (denied) return denied;

    const { url } = await req.json();
    if (!url) {
      return NextResponse.json({ error: 'Thiếu liên kết' }, { status: 400 });
    }
    const cleanUrl = String(url).trim();
    const urlCheck = await isSafeExternalUrl(cleanUrl);
    if (!urlCheck.safe) {
      return NextResponse.json({ error: `Liên kết không hợp lệ: ${urlCheck.reason}` }, { status: 403 });
    }

    // [V37-H24] Chống tạo trùng truyện khi cùng sourceUrl đã tồn tại
    const existingStory = await prisma.story.findFirst({
      where: { sourceUrl: cleanUrl },
      select: { id: true, title: true, isApproved: true },
    });
    if (existingStory) {
      return NextResponse.json(
        {
          error: existingStory.isApproved
            ? `Truyện "${existingStory.title}" đã tồn tại và đang công khai.`
            : `Truyện "${existingStory.title}" đã nằm trong danh sách chờ duyệt.`,
          existingId: existingStory.id,
        },
        { status: 409 }
      );
    }

    // 1. Scrape raw data
    const rawData = await scrapeStory(cleanUrl);

    // 2. Optimize with AI
    const optimizedData = await analyzeAndOptimizeStory(rawData);

    // 3. Create a pending story in DB (lưu đủ mainCharacter & tags/category)
    const tagsStr = Array.isArray(optimizedData.tags) && optimizedData.tags.length > 0
      ? optimizedData.tags.join(', ')
      : undefined;
    const story = await prisma.story.create({
      data: {
        title: optimizedData.title,
        author: optimizedData.author,
        description: optimizedData.description,
        coverImage: optimizedData.coverImage,
        mainCharacter: optimizedData.mainCharacter || undefined,
        tags: tagsStr,
        category: tagsStr,
        sourceUrl: cleanUrl,
        status: 0,
        isApproved: false, // Wait for admin to confirm
        type: 0 // Default to novel
      }
    });

    return NextResponse.json(story);

  } catch (error: any) {
    if (error instanceof ScraperBlockedError) {
      return NextResponse.json(
        { error: error.message, code: error.code, suggestion: error.suggestion },
        { status: 422 }
      );
    }
    console.error('Admin Scrape Error:', error);
    return NextResponse.json({ error: 'Không thể thu thập dữ liệu từ liên kết này.' }, { status: 500 });
  }
}
