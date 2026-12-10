import { PrismaClient } from '@prisma/client';
import { novels, sampleChapters } from '../../src/models/MockDatabase';

const prisma = new PrismaClient();


async function main() {
  console.log('Start seeding...');
  
  // Xóa dữ liệu cũ (nếu có)
  await prisma.chapter.deleteMany({});
  await prisma.story.deleteMany({});
  
  for (const novel of novels) {
    // Determine status: 0 for Ongoing, 1 for Completed
    const status = novel.status === 'Hoàn thành' ? 1 : 0;
    
    await prisma.story.create({
      data: {
        id: novel.id,
        title: novel.title,
        author: novel.author,
        description: novel.description,
        coverImage: novel.coverImage,
        category: novel.genre.join(', '),
        status: status,
      }
    });
    console.log(`Created story: ${novel.title}`);
  }
  
  for (const chapter of sampleChapters) {
    if (novels.some(n => n.id === chapter.novelId)) {
      await prisma.chapter.create({
        data: {
          id: chapter.id,
          storyId: chapter.novelId,
          chapterNumber: chapter.number,
          title: chapter.title,
          contentOriginal: chapter.content,
        }
      });
      console.log(`Created chapter: ${chapter.title}`);
    }
  }

  console.log('Seeding finished.');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
