import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log("--- Dang khoi tao 3 tai khoan mau (Owner, Admin, User) ---");

  const accounts = [
    {
      username: 'chu-so-huu',
      email: 'owner@lumina.com',
      password: 'owner123',
      role: 2 // Owner
    },
    {
      username: 'quan-tri-vien',
      email: 'admin@lumina.com',
      password: 'admin123',
      role: 1 // Admin
    },
    {
      username: 'thanh-vien',
      email: 'user@lumina.com',
      password: 'user123',
      role: 0 // Member
    }
  ];

  for (const acc of accounts) {
    const hashedPassword = await bcrypt.hash(acc.password, 10);
    
    // Upsert: Create if not exist, otherwise do nothing
    const user = await prisma.user.upsert({
      where: { email: acc.email },
      update: {},
      create: {
        username: acc.username,
        email: acc.email,
        passwordHash: hashedPassword,
        role: acc.role,
        provider: 0,
        settings: {
          create: {
            theme: 1
          }
        }
      }
    });

    console.log(`- ${acc.role === 2 ? '[OWNER]' : acc.role === 1 ? '[ADMIN]' : '[USER] '} Tai khoan: ${acc.email} | Mat khau: ${acc.password}`);
  }

  console.log("\nTHÀNH CÔNG: Đã khởi tạo bộ tài khoản thử nghiệm.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
