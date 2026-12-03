import { NextResponse } from 'next/server';
import { scrapeStory, analyzeAndOptimizeStory } from '@/lib/scraper';
import { isSafeExternalUrl } from '@/lib/url-security';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role < 1) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { url } = await req.json();
    if (!url) {
      return NextResponse.json({ error: 'Thiếu liên kết' }, { status: 400 });
    }
    const urlCheck = await isSafeExternalUrl(url);
    if (!urlCheck.safe) {
      return NextResponse.json({ error: `Liên kết không hợp lệ: ${urlCheck.reason}` }, { status: 403 });
    }

    // 1. Scrape raw data
    const rawData = await scrapeStory(url);

    // 2. Optimize with AI
    const optimizedData = await analyzeAndOptimizeStory(rawData);

    // 3. Create a pending story in DB
    const story = await prisma.story.create({
      data: {
        title: optimizedData.title,
        author: optimizedData.author,
        description: optimizedData.description,
        coverImage: optimizedData.coverImage,
        sourceUrl: url,
        status: 0,
        isApproved: false, // Wait for admin to confirm
        type: 0 // Default to novel
      }
    });

    return NextResponse.json(story);

  } catch (error: any) {
    console.error('Admin Scrape Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
