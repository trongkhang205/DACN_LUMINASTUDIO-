import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function checkAdmin() {
  const session = await getServerSession(authOptions);
  return session?.user && (session.user as any).role >= 1;
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkAdmin())) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await params;
    const story = await prisma.story.findUnique({
      where: { id }
    });

    if (!story) return NextResponse.json({ message: "Not Found" }, { status: 404 });
    return NextResponse.json(story);
  } catch (error: any) {
    console.error("GET Error:", error);
    return NextResponse.json({ message: error.message }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkAdmin())) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await params;
    const body = await req.json();
    const { title, author, description, category, status, type, rating, coverImage, tags, createdAt } = body;

    const dataToUpdate: any = {
      title,
      author,
      description,
      category,
      status: Number(status),
      type: Number(type),
      rating: Number(rating),
      coverImage,
      tags,
      isApproved: body.isApproved
    };

    if (createdAt) {
       dataToUpdate.createdAt = new Date(createdAt);
    }

    const updatedStory = await prisma.story.update({
      where: { id },
      data: dataToUpdate
    });

    return NextResponse.json(updatedStory);
  } catch (error: any) {
    console.error("Update Error:", error);
    return NextResponse.json({ message: error.message }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkAdmin())) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await params;
    const { isApproved } = await req.json();

    const updated = await prisma.story.update({
      where: { id },
      data: { isApproved: Boolean(isApproved) }
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    return NextResponse.json({ message: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkAdmin())) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await params;
    
    // Tìm các chapterId thuộc bộ truyện này để xử lý ràng buộc khóa ngoại
    const chapters = await prisma.chapter.findMany({
      where: { storyId: id },
      select: { id: true }
    });
    const chapterIds = chapters.map(c => c.id);

    // Manual cleanup for relations with onDelete: NoAction in schema.prisma
    // to avoid Foreign Key constraint errors on SQL Server.
    await prisma.$transaction([
      // Gỡ liên kết Transaction với story và chapter để lưu vết số dư mà không chặn xóa
      prisma.transaction.updateMany({
        where: {
          OR: [
            { storyId: id },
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
            { storyId: id },
            { chapterId: { in: chapterIds } }
          ]
        }
      }),
      prisma.readingHistory.deleteMany({
        where: {
          OR: [
            { storyId: id },
            { chapterId: { in: chapterIds } }
          ]
        }
      }),
      prisma.bookmark.deleteMany({ where: { storyId: id } }),
      prisma.like.deleteMany({ where: { storyId: id } }),
      prisma.chapterImage.deleteMany({ where: { chapterId: { in: chapterIds } } }),
      prisma.chapter.deleteMany({ where: { storyId: id } }),
      prisma.story.delete({ where: { id } })
    ]);

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ message: error.message }, { status: 500 });
  }
}
