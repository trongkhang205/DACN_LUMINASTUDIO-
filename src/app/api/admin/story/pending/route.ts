import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role < 1) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const pendingStories = await prisma.story.findMany({
      where: { isApproved: false },
      orderBy: { createdAt: 'desc' }
    });

    return NextResponse.json(pendingStories);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
