import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !(session.user as any)?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rl = checkRateLimit(`avatar:${(session.user as any).id}`, 10, 5 * 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Bạn thay đổi ảnh đại diện quá nhanh, thử lại sau ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json({ error: 'Không tìm thấy file' }, { status: 400 });
    }

    // --- Validate MIME type (whitelist) ---
    const ALLOWED_MIME: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png':  'png',
      'image/webp': 'webp',
    };
    const mimeType = file.type;
    if (!ALLOWED_MIME[mimeType]) {
      return NextResponse.json(
        { error: 'Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.' },
        { status: 415 }
      );
    }

    // --- Validate file size (max 2 MB) ---
    const MAX_SIZE = 2 * 1024 * 1024; // 2 MB
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: 'Kích thước ảnh không được vượt quá 2 MB.' },
        { status: 413 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Kiểm tra magic bytes thật của file ảnh (không tin vào header file.type có thể giả mạo)
    let realExt: 'jpg' | 'png' | 'webp' | null = null;
    if (buffer.length >= 12) {
      if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) realExt = 'jpg';
      else if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) realExt = 'png';
      else if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') realExt = 'webp';
    }
    if (!realExt) {
      return NextResponse.json(
        { error: 'Nội dung file không phải ảnh JPG, PNG hoặc WebP hợp lệ.' },
        { status: 400 }
      );
    }

    const uploadDir = path.resolve(process.cwd(), 'public', 'uploads', 'avatars');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const safeUserId = String((session.user as any).id).replace(/[^a-zA-Z0-9_-]/g, '');
    const fileName = `${safeUserId}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${realExt}`;
    const filePath = path.resolve(uploadDir, fileName);
    if (!filePath.startsWith(uploadDir + path.sep)) {
      return NextResponse.json({ error: 'Đường dẫn không hợp lệ' }, { status: 400 });
    }

    fs.writeFileSync(filePath, buffer);

    const fileUrl = `/api/uploads/avatars/${fileName}`;

    return NextResponse.json({ url: fileUrl });
  } catch (error) {
    console.error('Avatar Upload Error:', error);
    return NextResponse.json({ error: 'Lỗi server khi upload' }, { status: 500 });
  }
}
