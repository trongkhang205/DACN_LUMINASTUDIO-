import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

export default withAuth(
  function middleware(req) {
    const token = req.nextauth.token;
    const pathname = req.nextUrl.pathname;

    // Chặn người dùng không đủ quyền (fail-closed: bắt buộc role là số >= 1)
    if (pathname.startsWith("/admin")) {
      const role = typeof token?.role === "number" ? token.role : Number(token?.role);
      if (!token || !Number.isFinite(role) || role < 1) {
        const loginUrl = new URL("/login", req.url);
        loginUrl.searchParams.set("error", "AccessDenied");
        return NextResponse.redirect(loginUrl);
      }
    }

    return NextResponse.next();
  },
  {
    callbacks: {
      // Chỉ cho phép request có token hợp lệ đi qua hàm middleware trên
      authorized: ({ token }) => !!token,
    },
  }
);

export const config = {
  // Bảo vệ các route yêu cầu đăng nhập
  matcher: [
    "/admin/:path*",
    "/library/:path*",
    "/settings/:path*",
  ],
};
