import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  createPasswordResetChallenge,
  isSmtpConfigured,
  sendPasswordResetEmail,
} from "@/lib/password-reset";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`forgot-pwd:${ip}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          message: `Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau ${rl.retryAfterSec} giây.`,
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!email || !EMAIL_RE.test(email) || email.length > 254) {
      return NextResponse.json(
        { message: "Vui lòng nhập địa chỉ email hợp lệ." },
        { status: 400 }
      );
    }

    // [V37-H06] Giới hạn tốc độ riêng theo từng email chống spam hộp thư
    const rlEmail = checkRateLimit(`forgot-pwd-email:${email}`, 3, 15 * 60 * 1000);
    if (!rlEmail.allowed) {
      return NextResponse.json(
        {
          message: `Email này vừa được yêu cầu mã xác nhận. Vui lòng thử lại sau ${rlEmail.retryAfterSec} giây.`,
        },
        { status: 429, headers: { "Retry-After": String(rlEmail.retryAfterSec) } }
      );
    }

    if (!isSmtpConfigured()) {
      return NextResponse.json(
        {
          code: "SMTP_NOT_CONFIGURED",
          message:
            "Hệ thống gửi email khôi phục mật khẩu chưa được cấu hình SMTP trên máy chủ. Nếu bạn đăng ký bằng Google, vui lòng dùng nút Tiếp tục với Google; hoặc liên hệ quản trị viên.",
        },
        { status: 503 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        username: true,
        email: true,
        passwordHash: true,
        provider: true,
      },
    });

    // [V37-H06] Trả phản hồi trung lập chống dò tìm email / loại tài khoản
    if (!user || (!user.passwordHash && user.provider === 1)) {
      return NextResponse.json({
        success: true,
        message:
          "Nếu email này đã đăng ký mật khẩu trên Lumina Studio, mã xác nhận 6 chữ số sẽ được gửi tới hộp thư của bạn (có hiệu lực 10 phút).",
        expiresAt: Date.now() + 10 * 60 * 1000,
      });
    }

    const { otp, challengeToken, expiresAt } = createPasswordResetChallenge({
      userId: user.id,
      email: user.email,
      currentPasswordHash: user.passwordHash || "NO_PASSWORD_SET",
    });

    try {
      await sendPasswordResetEmail({
        to: user.email,
        username: user.username,
        otp,
      });
    } catch (mailErr) {
      console.error("[forgot-password] SMTP send failed:", mailErr);
      return NextResponse.json(
        {
          message:
            "Không thể gửi email xác nhận lúc này. Vui lòng kiểm tra kết nối hoặc thử lại sau ít phút.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Mã xác nhận 6 chữ số đã được gửi tới email của bạn (có hiệu lực 10 phút).",
      challengeToken,
      expiresAt,
    });
  } catch (error) {
    console.error("[forgot-password] Error:", error);
    return NextResponse.json(
      { message: "Lỗi hệ thống khi xử lý yêu cầu đặt lại mật khẩu." },
      { status: 500 }
    );
  }
}
