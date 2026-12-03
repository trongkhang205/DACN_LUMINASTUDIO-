require('dotenv/config');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');

const prisma = new PrismaClient();

const LONG_CHAPTER_TEXT = `Đêm thanh vắng trên đỉnh Thanh Vân, sương mù bảng lảng trôi qua từng mái ngói rêu phong của Tàng Kinh Các. Lâm Phong khoác chiếc áo bào xanh đã bạc màu vì sương gió, lặng lẽ đứng bên lan can gỗ nhìn xuống biển mây cuộn trào phía dưới. Trong tay thiếu niên là thanh cổ kiếm không vỏ, thân kiếm mang theo những đường vân mờ nhạt như tinh tú ẩn hiện giữa màn đêm.

"Lâm Phong, ngươi vẫn chưa nghỉ ngơi sao?" Một giọng nói trầm ấm vang lên từ phía sau. Sư huynh Sở Mặc bước ra khỏi hành lang, tay cầm hai bình rượu ấm, ánh mắt lộ vẻ quan tâm xen lẫn chút lo âu. "Ngày mai chính là kỳ đại tỷ nội môn của Thanh Vân Tông. Đối thủ đầu tiên của đệ lại là Triệu Thiên Vũ — người vừa đột phá Trúc Cơ trung kỳ tuần trước."

Lâm Phong khẽ mỉm cười, xoay người đón lấy bình rượu. "Đa tạ sư huynh đã bận tâm. Tu vi của đệ tuy mới dừng ở Luyện Khí tầng chín, nhưng ba tháng qua ở sau núi, đệ đã lĩnh ngộ được thức thứ ba của Tinh Thần Kiếm Quyết. Chưa chắc ai thắng ai thua đâu."

Sở Mặc bật cười khẽ, vỗ vai sư đệ: "Khẩu khí không nhỏ! Nhưng nhớ kỹ, trên lôi đài không được chủ quan. Triệu Thiên Vũ nổi tiếng ra tay tàn độc, lại có Hộ Tâm Kính do trưởng lão ban tặng. Nếu thấy thế không ổn, cứ nhận thua giữ mạng, quân tử báo thù mười năm chưa muộn."

"Đệ hiểu rồi, sư huynh yên tâm." Lâm Phong ngẩng đầu nhìn bầu trời đầy sao. Gió đêm thổi tung mái tóc đen, mang theo hương thông dịu nhẹ. Trong lòng thiếu niên, một tia kiếm ý sắc bén lặng lẽ thức tỉnh, rung lên khe khẽ theo từng nhịp thở.

Sáng hôm sau, tiếng chuông đồng ngân vang khắp chín ngọn núi Thanh Vân. Quảng trường Diễn Võ rộng hàng trăm trượng đã chật kín đệ tử nội ngoại môn. Trên đài cao, các vị trưởng lão khoác đạo bào trắng ngồi ngay ngắn, ánh mắt dõi theo mười hai tòa lôi đài đá xanh bên dưới.

"Trận thứ ba, lôi đài số năm: Lâm Phong đối đầu Triệu Thiên Vũ!"

Tiếng hô của chấp sự vừa dứt, cả quảng trường liền xôn xao bàn tán. Một bên là thiên tài nội môn nổi danh khắp tông, một bên chỉ là đệ tử bình thường quanh năm ở hậu sơn luyện kiếm. Triệu Thiên Vũ phi thân lên đài trước, áo gấm phất phơ, khóe miệng nhếch lên đầy ngạo mạn: "Lâm Phong, nếu ngươi tự biết lượng sức mà quỳ xuống nhận thua ngay bây giờ, ta có thể nể mặt Sở Mặc mà tha cho ngươi khỏi nằm liệt giường nửa năm."

Lâm Phong không đáp, chỉ nhẹ nhàng bước từng bậc thang đá lên lôi đài. Khi mũi giày chạm mặt đá xanh, cổ kiếm trong tay chàng khẽ ngân lên một tiếng trong trẻo như tiếng phượng hót. Một luồng kiếm khí thuần khiết tỏa ra, khiến những đệ tử đứng gần lôi đài phải bất giác lùi lại hai bước.

"Chiến đi!" Chấp sự phất cờ lệnh.

Ngay khoảnh khắc lá cờ rơi xuống, Triệu Thiên Vũ hóa thành một đạo tàn ảnh lao tới, trường thương trong tay bùng lên ngọn lửa đỏ rực, thế công như cuồng phong bão táp. Lâm Phong vẫn đứng yên như núi, đôi mắt sáng rực phản chiếu mũi thương đang lao đến trước mặt. Đến khi mũi thương chỉ còn cách mi tâm ba tấc, thiếu niên mới khẽ nghiêng người, cổ kiếm vẽ nên một đường cung bạc lấp lánh như dải ngân hà xé toạc màn đêm.

"Keng!"

Tiếng kim loại va chạm vang dội khắp quảng trường. Kình phong cuộn tròn thổi tung bụi đá. Trước ánh mắt kinh ngạc của hàng nghìn đệ tử Thanh Vân Tông, thân hình Triệu Thiên Vũ bị chấn lùi liền bảy bước, còn Lâm Phong vẫn đứng vững vàng giữa tâm lôi đài, mũi kiếm hướng xiên xuống đất, thần thái bình thản như nước mùa thu.`;

async function main() {
  console.log('=== LUMINA STUDIO SEEDING START ===');

  // 1. Seed 3 Standard Accounts (Admin, VIP, Reader)
  const accounts = [
    {
      username: 'admin_lumina',
      email: 'admin@luminatruyen.click',
      pass: 'LuminaAdmin@2026',
      role: 2,
      balance: 50000,
    },
    {
      username: 'vip_reader',
      email: 'vip@luminatruyen.click',
      pass: 'LuminaVip@2026',
      role: 0,
      balance: 1000,
    },
    {
      username: 'demo_reader',
      email: 'reader@luminatruyen.click',
      pass: 'LuminaUser@2026',
      role: 0,
      balance: 0,
    },
  ];

  for (const acc of accounts) {
    const hash = await bcrypt.hash(acc.pass, 10);
    const user = await prisma.user.upsert({
      where: { email: acc.email },
      update: { role: acc.role },
      create: {
        username: acc.username,
        email: acc.email,
        passwordHash: hash,
        provider: 0,
        role: acc.role,
      },
    });
    await prisma.wallet.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id, balance: acc.balance },
    });
    console.log(`  [User] ${acc.email} (role=${acc.role}, id=${user.id})`);
  }

  // 2. Seed Light Novel #1 (Tiên Hiệp — Long Chapter + VIP Chapter + Glossary)
  let novel1 = await prisma.story.findFirst({ where: { title: 'Tinh Thần Kiếm Đạo' } });
  if (!novel1) {
    novel1 = await prisma.story.create({
      data: {
        title: 'Tinh Thần Kiếm Đạo',
        author: 'Lạc Tuyết',
        description:
          'Thiếu niên Lâm Phong mang theo thanh cổ kiếm nơi hậu sơn Thanh Vân Tông, từng bước lĩnh ngộ Tinh Thần Kiếm Quyết và viết nên truyền kỳ giữa cửu thiên tinh hải.',
        coverImage: '/uploads/demo/cover_novel_1.png',
        category: 'Tiên Hiệp',
        mainCharacter: 'Lâm Phong',
        tags: 'Tiên Hiệp,Kiếm Đạo,Nhiệt Huyết,Huyền Huyễn',
        status: 0,
        type: 0,
        rating: 4.9,
        ratingCount: 128,
        views: 15420,
        isVip: false,
        isApproved: true,
      },
    });
  }

  await prisma.chapter.upsert({
    where: { storyId_chapterNumber: { storyId: novel1.id, chapterNumber: 1 } },
    update: { contentOriginal: LONG_CHAPTER_TEXT },
    create: {
      storyId: novel1.id,
      chapterNumber: 1,
      title: 'Chương 1: Cổ Kiếm Trên Đỉnh Thanh Vân',
      contentOriginal: LONG_CHAPTER_TEXT,
      isVip: false,
      price: 0,
      views: 5200,
    },
  });

  await prisma.chapter.upsert({
    where: { storyId_chapterNumber: { storyId: novel1.id, chapterNumber: 2 } },
    update: { title: 'Chương 2: Nhất Kiếm Phá Thương', isVip: false, price: 0 },
    create: {
      storyId: novel1.id,
      chapterNumber: 2,
      title: 'Chương 2: Nhất Kiếm Phá Thương',
      contentOriginal:
        'Trên lôi đài số năm, Triệu Thiên Vũ sắc mặt tái mét, không ngờ một đệ tử Luyện Khí tầng chín lại có thể đỡ trọn toàn lực một thương của mình.\n\n"Hảo tiểu tử! Giấu nghề kỹ lắm!" Hắn gầm lên một tiếng, linh lực Trúc Cơ trung kỳ bùng phát dữ dội. Ngọn lửa quanh thân trường thương lập tức hóa thành một con Hỏa Xà khổng lồ lao thẳng về phía Lâm Phong.\n\nLâm Phong hít sâu một hơi, tinh thần lực trong thức hải khẽ chấn động. Thức thứ ba của Tinh Thần Kiếm Quyết — Ngân Hà Lạc Nhật — lần đầu tiên hiện thế trước mắt toàn bộ Thanh Vân Tông!',
      isVip: false,
      price: 0,
      views: 3100,
    },
  });

  const existingGlossary = await prisma.storyGlossary.count({ where: { storyId: novel1.id } });
  if (existingGlossary === 0) {
    await prisma.storyGlossary.createMany({
      data: [
        { storyId: novel1.id, sourceTerm: 'Lin Feng', targetTerm: 'Lâm Phong', pronounRule: 'huynh/đệ', note: 'Nhân vật chính' },
        { storyId: novel1.id, sourceTerm: 'Chu Mo', targetTerm: 'Sở Mặc', pronounRule: 'sư huynh/đệ', note: 'Đại sư huynh' },
        { storyId: novel1.id, sourceTerm: 'Qingyun Sect', targetTerm: 'Thanh Vân Tông', pronounRule: null, note: 'Tên tông môn' },
      ],
    });
  }

  // 3. Seed Manga Demo #1 (type = 1, 2 local oval-bubble comic pages for instant Studio & Reader testing)
  let manga1 = await prisma.story.findFirst({ where: { title: 'Starblade Chronicles (Manga Demo)' } });
  if (!manga1) {
    manga1 = await prisma.story.create({
      data: {
        title: 'Starblade Chronicles (Manga Demo)',
        author: 'Lumina Studio',
        description:
          'Bộ truyện tranh mẫu dùng để kiểm chứng trực tiếp AI Manga Studio: tẩy chữ theo đường cong bong bóng, dịch đa ngôn ngữ (Việt/Anh/Nhật/Hàn), Cache 2 tầng SHA-256 và so sánh Trước/Sau.',
        coverImage: '/uploads/demo/cover_manga_1.png',
        category: 'Hành Động',
        mainCharacter: 'Lin Feng',
        tags: 'Manga,Hành Động,Giả Tưởng,AI Demo',
        status: 0,
        type: 1,
        rating: 4.8,
        ratingCount: 64,
        views: 8900,
        isVip: false,
        isApproved: true,
      },
    });
  }

  const mangaChap1 = await prisma.chapter.upsert({
    where: { storyId_chapterNumber: { storyId: manga1.id, chapterNumber: 1 } },
    update: {},
    create: {
      storyId: manga1.id,
      chapterNumber: 1,
      title: 'Chapter 1: Awakening of the Starblade',
      contentOriginal: '',
      isVip: false,
      price: 0,
      views: 2450,
    },
  });

  const imgCount = await prisma.chapterImage.count({ where: { chapterId: mangaChap1.id } });
  if (imgCount === 0) {
    await prisma.chapterImage.createMany({
      data: [
        { chapterId: mangaChap1.id, url: '/uploads/demo/manga_page_1.png', order: 0 },
        { chapterId: mangaChap1.id, url: '/uploads/demo/manga_page_2.png', order: 1 },
      ],
    });
  }

  const mGlossary = await prisma.storyGlossary.count({ where: { storyId: manga1.id } });
  if (mGlossary === 0) {
    await prisma.storyGlossary.createMany({
      data: [
        { storyId: manga1.id, sourceTerm: 'Lin Feng', targetTerm: 'Lâm Phong', pronounRule: 'huynh/đệ', note: 'Main character' },
        { storyId: manga1.id, sourceTerm: 'Starblade', targetTerm: 'Tinh Thần Kiếm', pronounRule: null, note: 'Legendary sword' },
      ],
    });
  }

  console.log(`  [Novel] ${novel1.title} (id=${novel1.id})`);
  console.log(`  [Manga] ${manga1.title} (id=${manga1.id}, chap1=${mangaChap1.id})`);
  console.log('=== LUMINA STUDIO SEEDING COMPLETE ===');
}

main()
  .catch((e) => {
    console.error('SEED ERROR:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
