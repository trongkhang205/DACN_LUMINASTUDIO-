import { NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { verifyPasswordResetChallenge } from "@/lib/password-reset";

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`reset-pwd:${ip}`, 12, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          message: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${rl.retryAfterSec} giây.`,
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const otp = typeof body?.otp === "string" ? body.otp.trim() : "";
    const challengeToken = typeof body?.challengeToken === "string" ? body.challengeToken.trim() : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    if (!email || !otp || !challengeToken || !newPassword) {
      return NextResponse.json(
        { message: "Vui lòng điền đầy đủ email, mã xác nhận 6 số và mật khẩu mới." },
        { status: 400 }
      );
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      return NextResponse.json(
        { message: "Mật khẩu mới phải có độ dài từ 8 đến 128 ký tự." },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, passwordHash: true },
    });

    if (!user) {
      return NextResponse.json(
        { message: "Email hoặc mã xác nhận không hợp lệ." },
        { status: 400 }
      );
    }

    const verified = verifyPasswordResetChallenge({
      challengeToken,
      otp,
      expectedEmail: user.email,
      currentPasswordHash: user.passwordHash || "NO_PASSWORD_SET",
    });

    if (!verified.ok) {
      return NextResponse.json(
        {
          code: verified.code,
          message: verified.message,
          remainingAttempts: verified.remainingAttempts,
        },
        { status: 400 }
      );
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: hashedPassword,
        tokenVersion: { increment: 1 }, // [V37-H06] Thu hồi mọi phiên đăng nhập JWT cũ
      },
    });

    return NextResponse.json({
      success: true,
      message: "Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.",
    });
  } catch (error) {
    console.error("[reset-password] Error:", error);
    return NextResponse.json(
      { message: "Lỗi hệ thống khi đặt lại mật khẩu." },
      { status: 500 }
    );
  }
}
