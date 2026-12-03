import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_.\s\u00C0-\u1EF9]{3,30}$/;

export async function POST(req: Request) {
  try {
    // Chống bot spam tạo hàng loạt tài khoản & đốt CPU bcrypt
    const ip = getClientIp(req);
    const rl = checkRateLimit(`register:${ip}`, 5, 60 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { message: `Bạn đã đăng ký quá nhiều lần. Vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!username || !email || !password) {
      return NextResponse.json(
        { message: "Vui lòng cung cấp đầy đủ thông tin" },
        { status: 400 }
      );
    }

    if (!USERNAME_RE.test(username)) {
      return NextResponse.json(
        { message: "Tên tài khoản phải từ 3–30 ký tự và không chứa ký tự đặc biệt" },
        { status: 400 }
      );
    }

    if (!EMAIL_RE.test(email) || email.length > 254) {
      return NextResponse.json(
        { message: "Địa chỉ email không hợp lệ" },
        { status: 400 }
      );
    }

    if (password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { message: "Mật khẩu phải có độ dài từ 8 đến 128 ký tự" },
        { status: 400 }
      );
    }

    // Kiểm tra user tồn tại
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [{ email }, { username }],
      },
    });

    if (existingUser) {
      return NextResponse.json(
        { message: "Email hoặc tên tài khoản đã tồn tại" },
        { status: 400 }
      );
    }

    // Mã hóa mật khẩu (bcrypt 12 rounds)
    const hashedPassword = await bcrypt.hash(password, 12);

    // Tạo User mới cùng Settings (không tạo Wallet dư thừa sau khi đã bỏ hệ thống Xu)
    const user = await prisma.user.create({
      data: {
        username,
        email,
        passwordHash: hashedPassword,
        provider: 0,
        settings: {
          create: {
            theme: 1,
          },
        },
      },
    });

    return NextResponse.json(
      { message: "Đăng ký thành công", userId: user.id },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Register Error:", error);
    return NextResponse.json(
      { message: "Lỗi hệ thống khi đăng ký" },
      { status: 500 }
    );
  }
}
