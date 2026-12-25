import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export enum UserRole {
  USER = 0,
  MANAGER = 1,
  OWNER = 2,
}

/**
 * Kiểm tra xem người dùng hiện tại có quyền hạn tối thiểu yêu cầu không.
 */
export async function isAdmin() {
  const session = await getServerSession(authOptions);
  return (session?.user as any)?.role >= UserRole.MANAGER;
}

export async function isOwner() {
  const session = await getServerSession(authOptions);
  return (session?.user as any)?.role === UserRole.OWNER;
}

/**
 * Trình bảo vệ API (Guard)
 * Nếu không có quyền, trả về NextResponse báo lỗi 403.
 */
export async function adminGuard() {
  const session = await getServerSession(authOptions);
  
  if (!session?.user) {
    return NextResponse.json({ message: "Vui lòng đăng nhập" }, { status: 401 });
  }

  const role = Number((session.user as any).role);
  if (!Number.isFinite(role) || role < UserRole.MANAGER) {
    return NextResponse.json({ message: "Bạn không có quyền truy cập khu vực này (Yêu cầu Manager trở lên)" }, { status: 403 });
  }

  return null; // Không có lỗi
}

/**
 * Kiểm tra tồn tại và quyền truy cập chương truyện (miễn phí đọc 100%)
 */
export async function verifyChapterAccess(chapterId: string): Promise<{
  allowed: boolean;
  message?: string;
  reason?: "NOT_FOUND" | "UNAUTHORIZED";
  chapter?: any;
}> {
  const chapter = await prisma.chapter.findUnique({
    where: { id: chapterId },
    select: {
      id: true,
      storyId: true,
      title: true,
      story: { select: { isApproved: true } },
    }
  });

  if (!chapter) {
    return { allowed: false, reason: "NOT_FOUND", message: "Chương không tồn tại." };
  }

  if (!chapter.story?.isApproved) {
    const isAdminUser = await isAdmin();
    if (!isAdminUser) {
      return { allowed: false, reason: "NOT_FOUND", message: "Truyện chưa được duyệt công khai." };
    }
  }

  return { allowed: true, chapter };
}
