import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function requireOwner(): Promise<{ error?: NextResponse; actorId?: string }> {
  const session = await getServerSession(authOptions);
  const actorId = (session?.user as { id?: string } | undefined)?.id;
  if (!session?.user || !actorId) {
    return { error: NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 }) };
  }
  if ((session.user as { role?: number }).role !== 2) {
    return { error: NextResponse.json({ message: "Không có quyền (Yêu cầu Owner)" }, { status: 403 }) };
  }
  return { actorId };
}

export async function GET(req: Request) {
  const check = await requireOwner();
  if (check.error) return check.error;

  try {
    const { searchParams } = new URL(req.url);
    const rawLimit = Number(searchParams.get("limit") || 200);
    const rawPage = Number(searchParams.get("page") || 1);
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(500, Math.floor(rawLimit)) : 200;
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(100, Math.floor(rawPage)) : 1;

    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        createdAt: true,
        avatar: true,
      },
    });
    return NextResponse.json(users);
  } catch (error) {
    console.error("[GET /api/admin/users] Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const check = await requireOwner();
  if (check.error) return check.error;

  try {
    const body = await req.json().catch(() => null);
    const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
    const role = body?.role;

    if (!userId) {
      return NextResponse.json({ message: "Thiếu userId" }, { status: 400 });
    }
    if (userId === check.actorId) {
      return NextResponse.json({ message: "Không thể tự thay đổi quyền của chính mình" }, { status: 400 });
    }
    if (typeof role !== "number" || !Number.isInteger(role) || role < 0 || role > 2) {
      return NextResponse.json({ message: "Role không hợp lệ" }, { status: 400 });
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { role },
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        createdAt: true,
        avatar: true,
      },
    });

    return NextResponse.json(updatedUser);
  } catch (error: any) {
    if (error?.code === "P2025") {
      return NextResponse.json({ message: "Không tìm thấy người dùng" }, { status: 404 });
    }
    console.error("[PATCH /api/admin/users] Error:", error);
    return NextResponse.json({ message: "Lỗi hệ thống" }, { status: 500 });
  }
}
