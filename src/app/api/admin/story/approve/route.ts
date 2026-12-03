import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role < 1) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { storyId, action, updateData } = await req.json();
    if (!storyId) {
      return NextResponse.json({ error: 'Thiếu ID truyện' }, { status: 400 });
    }

    if (action === 'approve') {
      const story = await prisma.story.update({
        where: { id: storyId },
        data: {
          ...updateData,
          isApproved: true
        }
      });
      return NextResponse.json({ message: 'Đã phê duyệt truyện thành công', story });
    } else if (action === 'reject') {
      const chapters = await prisma.chapter.findMany({
        where: { storyId },
        select: { id: true }
      });
      const chapterIds = chapters.map(c => c.id);

      await prisma.$transaction([
        prisma.transaction.updateMany({
          where: {
            OR: [
              { storyId },
              { chapterId: { in: chapterIds } }
            ]
          },
          data: {
            storyId: null,
            chapterId: null
          }
        }),
        prisma.comment.deleteMany({
          where: {
            OR: [
              { storyId },
              { chapterId: { in: chapterIds } }
            ]
          }
        }),
        prisma.readingHistory.deleteMany({
          where: {
            OR: [
              { storyId },
              { chapterId: { in: chapterIds } }
            ]
          }
        }),
        prisma.bookmark.deleteMany({ where: { storyId } }),
        prisma.like.deleteMany({ where: { storyId } }),
        prisma.chapterImage.deleteMany({ where: { chapterId: { in: chapterIds } } }),
        prisma.chapter.deleteMany({ where: { storyId } }),
        prisma.story.delete({ where: { id: storyId } })
      ]);
      return NextResponse.json({ message: 'Đã từ chối và xóa truyện' });
    }

    return NextResponse.json({ error: 'Hành động không hợp lệ' }, { status: 400 });

  } catch (error: any) {
    console.error('Admin Approval Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
