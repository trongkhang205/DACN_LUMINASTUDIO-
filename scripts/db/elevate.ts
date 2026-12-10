import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log("--- Bắt đầu nâng cấp quyền Chủ sở hữu ---");
  
  const user = await prisma.user.findFirst({
    orderBy: { createdAt: 'asc' }
  });

  if (!user) {
    console.error("LỖI: Không tìm thấy người dùng nào trong CSDL.");
    console.log("Vui lòng đăng ký tài khoản trên trang web trước khi chạy script này.");
    return;
  }

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { role: 2 }
  });

  console.log(`THÀNH CÔNG: Tài khoản '${updatedUser.username}' (${updatedUser.email}) đã được nâng cấp lên CHỦ SỞ HỮU (Role 2).`);
  console.log("Bây giờ bạn có thể đăng nhập và truy cập vào đường dẫn /admin");
}

main()
  .catch((e) => {
    console.error("Lỗi thực thi:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
