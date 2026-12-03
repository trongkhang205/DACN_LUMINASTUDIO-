import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Middleware-like check for Owner role (2)
async function checkOwner() {
  const session = await getServerSession(authOptions);
  if (!session?.user || (session.user as any).role !== 2) {
    return false;
  }
  return true;
}

export async function GET() {
  if (!(await checkOwner())) {
    return NextResponse.json({ message: "Không có quyền" }, { status: 403 });
  }

  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        createdAt: true,
        avatar: true
      }
    });
    return NextResponse.json(users);
  } catch (error) {
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const session = await getServerSession(authOptions);
  const actorId = (session?.user as any)?.id;
  if (!session?.user || (session.user as any).role !== 2) {
    return NextResponse.json({ message: "Không có quyền" }, { status: 403 });
  }

  try {
    const { userId, role } = await req.json();

    if (!userId || typeof userId !== "string") {
      return NextResponse.json({ message: "Thiếu userId" }, { status: 400 });
    }
    if (userId === actorId) {
      return NextResponse.json({ message: "Không thể tự thay đổi quyền của chính mình" }, { status: 400 });
    }
    if (typeof role !== 'number' || !Number.isInteger(role) || role < 0 || role > 2) {
      return NextResponse.json({ message: "Role không hợp lệ" }, { status: 400 });
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { role }
    });

    return NextResponse.json(updatedUser);
  } catch (error) {
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}
