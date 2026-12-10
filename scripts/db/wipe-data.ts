import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log("--- BAT DAU DON DEP DU LIEU ---");
  
  console.log("1. Dang tach lien ket Transaction voi truyen/chuong...");
  await prisma.transaction.updateMany({
    data: {
      storyId: null,
      chapterId: null
    }
  });

  console.log("2. Dang xoa binh luan, yeu thich, danh dau va lich su...");
  await prisma.comment.deleteMany();
  await prisma.like.deleteMany();
  await prisma.bookmark.deleteMany();
  await prisma.readingHistory.deleteMany();
  
  console.log("3. Dang xoa hinh anh chuong va chuong truyen...");
  await prisma.chapterImage.deleteMany();
  await prisma.chapter.deleteMany();
  
  console.log("4. Dang xoa cac bo truyen...");
  await prisma.story.deleteMany();

  console.log("\nTHANH CONG: He thong da duoc lam sach. Ban co the bat dau nap truyen moi.");
}

main()
  .catch((e) => {
    console.error("Loi khi don dep:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
