import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { safeDeleteLocalUpload } from '@/lib/story-delete';

export async function PUT(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !(session.user as any)?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    }
    const { avatar, username } = body;

    const userId = (session.user as any).id as string;
    const safeUserPrefix = userId.replace(/[^a-zA-Z0-9_-]/g, "");
    const dataToUpdate: any = {};
    if (avatar !== undefined) {
      let validAvatar = false;
      if (typeof avatar === 'string') {
        const cleanAvatar = avatar.split('?')[0].trim();
        const ownedLocalPrefix =
          cleanAvatar.startsWith(`/uploads/avatars/${safeUserPrefix}-`) ||
          cleanAvatar.startsWith(`/api/uploads/avatars/${safeUserPrefix}-`);
        if (ownedLocalPrefix && !cleanAvatar.includes('..') && !cleanAvatar.includes('\\')) {
          validAvatar = true;
        } else {
          try {
            const parsed = new URL(avatar);
            validAvatar = parsed.protocol === 'https:';
          } catch {
            validAvatar = false;
          }
        }
      }
      if (!validAvatar) {
        return NextResponse.json({ error: 'Đường dẫn ảnh đại diện không hợp lệ (chỉ chấp nhận ảnh đại diện của bạn hoặc https://)' }, { status: 400 });
      }
      dataToUpdate.avatar = avatar;
    }

    if (username !== undefined) {
      if (typeof username !== 'string') {
        return NextResponse.json({ error: 'Tên tài khoản không hợp lệ' }, { status: 400 });
      }
      const trimmed = username.trim();
      if (trimmed.length < 3 || trimmed.length > 30) {
        return NextResponse.json({ error: 'Tên tài khoản phải có độ dài từ 3 đến 30 ký tự' }, { status: 400 });
      }
      if (!/^[a-zA-Z0-9_.\s\u00C0-\u1EF9]+$/.test(trimmed)) {
        return NextResponse.json({ error: 'Tên tài khoản không được chứa ký tự đặc biệt' }, { status: 400 });
      }
      dataToUpdate.username = trimmed;
    }

    if (Object.keys(dataToUpdate).length === 0) {
      return NextResponse.json({ error: 'Không có dữ liệu gì để cập nhật' }, { status: 400 });
    }

    const prevUser = avatar !== undefined
      ? await prisma.user.findUnique({ where: { id: userId }, select: { avatar: true } })
      : null;

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: dataToUpdate,
    });

    // [V37-H08 + V39.1] Chỉ dọn ảnh đại diện cũ thuộc đúng userId và không còn ai tham chiếu
    if (
      prevUser?.avatar &&
      avatar !== undefined &&
      prevUser.avatar !== avatar &&
      (prevUser.avatar.startsWith(`/uploads/avatars/${safeUserPrefix}-`) ||
        prevUser.avatar.startsWith(`/api/uploads/avatars/${safeUserPrefix}-`))
    ) {
      const refCount = await prisma.user.count({ where: { avatar: prevUser.avatar } });
      if (refCount === 0) {
        await safeDeleteLocalUpload(prevUser.avatar);
      }
    }

    return NextResponse.json({
      message: 'Cập nhật hồ sơ thành công',
      user: {
        id: updatedUser.id,
        avatar: updatedUser.avatar,
        username: updatedUser.username,
      }
    });
  } catch (error: any) {
    // Mã lỗi P2002 của Prisma: Unique constraint failed
    if (error?.code === 'P2002') {
      return NextResponse.json({ error: 'Tên tài khoản này đã được sử dụng, vui lòng chọn tên khác.' }, { status: 400 });
    }
    console.error('Update Profile Error:', error);
    return NextResponse.json({ error: 'Lỗi khi cập nhật hồ sơ' }, { status: 500 });
  }
}
