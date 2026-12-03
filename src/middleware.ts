import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

export default withAuth(
  function middleware(req) {
    const token = req.nextauth.token;
    const pathname = req.nextUrl.pathname;

    // Chặn người dùng không đủ quyền (role < 1) vào khu vực Admin
    if (pathname.startsWith("/admin")) {
      if (!token || (token.role as number) < 1) {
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
