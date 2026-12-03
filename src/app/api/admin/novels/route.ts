import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user || (session.user as any).role < 1) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    const stories = await prisma.story.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        author: true,
        description: true,
        type: true,
        category: true,
        status: true,
        coverImage: true,
        rating: true,
        tags: true,
        createdAt: true,
        isApproved: true,
        sourceUrl: true,
        _count: { select: { chapters: true } }
      }
    });

    return NextResponse.json(stories.map(s => ({
      id: s.id,
      title: s.title,
      author: s.author,
      description: s.description,
      type: s.type,
      category: s.category,
      status: s.status,
      coverImage: s.coverImage,
      rating: s.rating,
      tags: s.tags,
      createdAt: s.createdAt,
      isApproved: s.isApproved,
      sourceUrl: s.sourceUrl,
      chapterCount: s._count.chapters,
    })));
  } catch (error) {
    return NextResponse.json({ message: "Error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user || (session.user as any).role < 1) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    const data = await req.json();
    
    if (!data.title) {
      return NextResponse.json({ message: "Thiếu tiêu đề" }, { status: 400 });
    }

    const newStory = await prisma.story.create({
      data: {
        title: data.title,
        author: data.author || "Unknown",
        description: data.description || "",
        type: data.type || 0,
        status: data.status || 0,
        coverImage: data.coverImage || "/covers/default.png",
        tags: data.tags || "",
        isApproved: true,
      }
    });
    
    return NextResponse.json(newStory);
  } catch (error) {
    console.error("Lỗi tạo truyện:", error);
    return NextResponse.json({ message: "Error" }, { status: 500 });
  }
}
