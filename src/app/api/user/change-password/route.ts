import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import bcrypt from "bcrypt";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, avatar: true, passwordHash: true, provider: true },
    });

    if (!user) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản." }, { status: 404 });
    }

    return NextResponse.json({
      username: user.username,
      email: user.email,
      avatar: user.avatar,
      hasPassword: Boolean(user.passwordHash),
      provider: user.provider,
    });
  } catch (error) {
    console.error("[change-password GET] Error:", error);
    return NextResponse.json({ error: "Không thể tải thông tin bảo mật." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) {
      return NextResponse.json({ error: "Vui lòng đăng nhập để đổi mật khẩu." }, { status: 401 });
    }

    const rl = checkRateLimit(`chg-pwd:${userId}:${getClientIp(req)}`, 8, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    if (newPassword.length < 8 || newPassword.length > 128) {
      return NextResponse.json(
        { error: "Mật khẩu mới phải có độ dài từ 8 đến 128 ký tự." },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true },
    });

    if (!user) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản." }, { status: 404 });
    }

    if (user.passwordHash) {
      if (!currentPassword) {
        return NextResponse.json({ error: "Vui lòng nhập mật khẩu hiện tại." }, { status: 400 });
      }
      const valid = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!valid) {
        return NextResponse.json({ error: "Mật khẩu hiện tại không chính xác." }, { status: 400 });
      }
      const isSame = await bcrypt.compare(newPassword, user.passwordHash);
      if (isSame) {
        return NextResponse.json(
          { error: "Mật khẩu mới không được trùng với mật khẩu hiện tại." },
          { status: 400 }
        );
      }
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: hashedPassword,
        tokenVersion: { increment: 1 }, // [V37-H06] Thu hồi mọi phiên đăng nhập JWT cũ trên thiết bị khác
      },
    });

    return NextResponse.json({
      success: true,
      message: user.passwordHash
        ? "Đổi mật khẩu thành công."
        : "Đã thiết lập mật khẩu cho tài khoản thành công.",
    });
  } catch (error) {
    console.error("[change-password POST] Error:", error);
    return NextResponse.json({ error: "Lỗi hệ thống khi cập nhật mật khẩu." }, { status: 500 });
  }
}
