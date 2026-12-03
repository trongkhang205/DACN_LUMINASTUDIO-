import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { adminGuard } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
  }

  const storyId = req.nextUrl.searchParams.get("storyId");
  if (!storyId) {
    return NextResponse.json({ message: "Thiếu storyId" }, { status: 400 });
  }

  try {
    const items = await prisma.storyGlossary.findMany({
      where: { storyId },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ success: true, glossary: items });
  } catch (error) {
    console.error("[Glossary GET] Error:", error);
    return NextResponse.json({ success: false, message: "Lỗi tải từ điển" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;

  try {
    const { storyId, sourceTerm, targetTerm, pronounRule, note } = await req.json();
    if (!storyId || !sourceTerm?.trim() || !targetTerm?.trim()) {
      return NextResponse.json({ message: "Thiếu storyId, thuật ngữ gốc hoặc bản dịch" }, { status: 400 });
    }
    if (sourceTerm.length > 200 || targetTerm.length > 200) {
      return NextResponse.json({ message: "Thuật ngữ không được vượt quá 200 ký tự" }, { status: 400 });
    }

    const item = await prisma.storyGlossary.create({
      data: {
        storyId,
        sourceTerm: sourceTerm.trim(),
        targetTerm: targetTerm.trim(),
        pronounRule: pronounRule?.trim() || null,
        note: note?.trim() || null,
      },
    });
    return NextResponse.json({ success: true, item }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message || "Lỗi lưu từ điển" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await adminGuard();
  if (denied) return denied;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ message: "Thiếu id" }, { status: 400 });
  }

  try {
    await prisma.storyGlossary.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message || "Lỗi xóa mục từ điển" }, { status: 500 });
  }
}
