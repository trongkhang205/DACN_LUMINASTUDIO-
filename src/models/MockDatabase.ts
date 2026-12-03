import { Novel, Chapter } from './types';

export const novels: Novel[] = [
  {
    id: '1',
    title: 'Phế Vật Tu Tiên',
    author: 'Thiên Tầm',
    coverImage: 'https://images.unsplash.com/photo-1711185892188-13f35959d3ca?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxmYW50YXN5JTIwYm9vayUyMGNvdmVyfGVufDF8fHx8MTc3NTI0NDE5OXww&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Một thiếu niên bị coi là phế vật, không có tư chất tu luyện. Nhưng một ngày nọ, anh vô tình nhặt được một chiếc nhẫn cổ, bên trong có linh hồn của một vị đại năng thượng cổ. Từ đó, hành trình tu tiên đầy gian nan của anh bắt đầu...',
    genre: ['Huyền Huyễn', 'Tu Tiên'],
    rating: 4.8,
    chapters: 2547,
    views: 15340000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Tu tiên', 'Hệ thống', 'Nghịch thiên', 'Xuyên không'],
  },
  {
    id: '2',
    title: 'Tình Yêu Thời Sinh Viên',
    author: 'Mộng Uyên',
    coverImage: 'https://images.unsplash.com/photo-1711185905420-0fd601705f0c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxyb21hbmNlJTIwbm92ZWwlMjBjb3ZlcnxlbnwxfHx8fDE3NzUzMDA4NDl8MA&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Câu chuyện tình yêu trong sáng giữa một nữ sinh giỏi giang và chàng hot boy trường. Họ gặp nhau trong những ngày đầu bước vào đại học, cùng nhau trải qua những kỷ niệm ngọt ngào và cả những khó khăn của tuổi trẻ...',
    genre: ['Ngôn Tình', 'Thanh Xuân'],
    rating: 4.6,
    chapters: 156,
    views: 8920000,
    status: 'Hoàn thành',
    ratingCount: 100, type: 0, tags: ['Hiện đại', 'Ngọt ngào', 'Học đường', 'HE'],
  },
  {
    id: '3',
    title: 'Vụ Án Bí Ẩn Phố Cổ',
    author: 'Trinh Thám Gia',
    coverImage: 'https://images.unsplash.com/photo-1698956483970-a47edef29331?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxteXN0ZXJ5JTIwdGhyaWxsZXIlMjBib29rfGVufDF8fHx8MTc3NTI1NzE1OXww&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Một loạt vụ án kỳ bí liên tiếp xảy ra tại khu phố cổ. Thanh tra trẻ tuổi với khả năng suy luận phi thường phải đối mặt với những bí ẩn chưa từng có. Mỗi manh mối đều dẫn đến một bí mật đen tối hơn...',
    genre: ['Trinh Thám', 'Kinh Dị'],
    rating: 4.7,
    chapters: 389,
    views: 6750000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Trinh thám', 'Hồi hộp', 'Logic', 'Kinh dị nhẹ'],
  },
  {
    id: '4',
    title: 'Chinh Phục Vũ Trụ',
    author: 'Tương Lai Viễn',
    coverImage: 'https://images.unsplash.com/photo-1554357395-dbdc356ca5da?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxzY2llbmNlJTIwZmljdGlvbiUyMGJvb2t8ZW58MXx8fHwxNzc1MjkxMzkxfDA&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Năm 2156, nhân loại đã bước vào kỷ nguyên du hành vũ trụ. Một phi hành đoàn được cử đi khám phá hành tinh xa xôi, nhưng họ phát hiện ra một nền văn minh ngoài hành tinh với công nghệ vượt trội...',
    genre: ['Khoa Học Viễn Tưởng'],
    rating: 4.5,
    chapters: 512,
    views: 5230000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Sci-fi', 'Vũ trụ', 'Công nghệ', 'Phiêu lưu'],
  },
  {
    id: '5',
    title: 'Lời Nguyền Ngôi Nhà Cổ',
    author: 'Đêm Đen',
    coverImage: 'https://images.unsplash.com/photo-1751883428233-8510a5c77785?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxob3Jyb3IlMjBub3ZlbCUyMGRhcmt8ZW58MXx8fHwxNzc1MzQxMDIyfDA&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Một gia đình chuyển đến ngôi nhà cổ kính ở ngoại ô. Nhưng rồi những hiện tượng kỳ lạ bắt đầu xảy ra. Tiếng bước chân về đêm, bóng đen lướt qua, và một lời nguyền từ hàng trăm năm trước dần hé lộ...',
    genre: ['Kinh Dị', 'Ma Quỷ'],
    rating: 4.4,
    chapters: 234,
    views: 4890000,
    status: 'Hoàn thành',
    ratingCount: 100, type: 0, tags: ['Kinh dị', 'Ma', 'Rùng rợn', 'Bí ẩn'],
  },
  {
    id: '6',
    title: 'Hành Trình Phiêu Lưu',
    author: 'Thám Hiểm Gia',
    coverImage: 'https://images.unsplash.com/photo-1647495161969-f6fe559317e5?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhZHZlbnR1cmUlMjBib29rJTIwY292ZXJ8ZW58MXx8fHwxNzc1MjgxNTQyfDA&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Một nhóm thám hiểm khởi hành tìm kiếm kho báu huyền thoại giữa rừng Amazon. Họ phải đối mặt với thiên nhiên khắc nghiệt, thú dữ, và những bí mật chôn giấu từ nền văn minh cổ đại...',
    genre: ['Phiêu Lưu', 'Hành Động'],
    rating: 4.6,
    chapters: 445,
    views: 7120000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Phiêu lưu', 'Hành động', 'Kho báu', 'Hấp dẫn'],
  },
  {
    id: '7',
    title: 'Hoàng Hậu Lạnh Lùng',
    author: 'Cổ Điển Tử',
    coverImage: 'https://images.unsplash.com/photo-1632038585992-fecf8a0cf59d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxoaXN0b3JpY2FsJTIwbm92ZWwlMjBib29rfGVufDF8fHx8MTc3NTM0MTAyMnww&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Xuyên không về triều đại phong kiến, cô trở thành hoàng hậu của vị hoàng đế lạnh lùng. Giữa hậu cung đầy âm mưu tranh đấu, cô phải dùng trí tuệ để sinh tồn và dần dần chinh phục trái tim người chồng băng giá...',
    genre: ['Ngôn Tình', 'Cổ Đại'],
    rating: 4.7,
    chapters: 678,
    views: 11250000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Xuyên không', 'Cổ đại', 'Hậu cung', 'Sủng'],
  },
  {
    id: '8',
    title: 'Võ Thần Thiên Hạ',
    author: 'Kiếm Khách',
    coverImage: 'https://images.unsplash.com/photo-1679076883788-5adc18358533?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtYXJ0aWFsJTIwYXJ0cyUyMGFzaWFufGVufDF8fHx8MTc3NTM0MTAyM3ww&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Trong thế giới võ đạo, sức mạnh là tất cả. Một thiếu niên từ làng nghèo với ý chí kiên cường, quyết tâm tu luyện võ công để trở thành võ thần mạnh nhất thiên hạ, bảo vệ những người mình yêu thương...',
    genre: ['Kiếm Hiệp', 'Huyền Huyễn'],
    rating: 4.8,
    chapters: 1893,
    views: 18670000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Võ hiệp', 'Tu luyện', 'Hệ thống', 'Nghịch thiên'],
  },
  {
    id: '9',
    title: 'Siêu Anh Hùng Học Đường',
    author: 'Marvel Fan',
    coverImage: 'https://images.unsplash.com/photo-1588497859490-85d1c17db96d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxjb21pYyUyMGJvb2slMjBjb2xvcmZ1bHxlbnwxfHx8fDE3NzUzNDEwMjN8MA&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Một học sinh trung học bình thường bỗng nhiên có được siêu năng lực sau một tai nạn. Cậu phải học cách sử dụng sức mạnh mới trong khi vẫn phải đối mặt với áp lực học tập và đánh bại những kẻ phản diện...',
    genre: ['Siêu Anh Hùng', 'Hành Động'],
    rating: 4.5,
    chapters: 328,
    views: 5640000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Siêu năng lực', 'Học đường', 'Hành động', 'Hài hước'],
  },
  {
    id: '10',
    title: 'Đế Vương Thành Thị',
    author: 'Đô Thị Nhân',
    coverImage: 'https://images.unsplash.com/photo-1636378740848-038d2432cb3b?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxtb2Rlcm4lMjB1cmJhbiUyMGNpdHl8ZW58MXx8fHwxNzc1MzQxMDIzfDA&ixlib=rb-4.1.0&q=80&w=1080',
    description: 'Vị đế vương tu chân mạnh nhất vũ trụ tái sinh về Trái Đất, trở thành học sinh trung học. Với ký ức và kinh nghiệm từ kiếp trước, anh bắt đầu xây dựng đế chế kinh doanh và thống trị thế giới ngầm...',
    genre: ['Đô Thị', 'Trọng Sinh'],
    rating: 4.6,
    chapters: 1547,
    views: 13890000,
    status: 'Đang cập nhật',
    ratingCount: 100, type: 0, tags: ['Trọng sinh', 'Đô thị', 'Tổng tài', 'Tu tiên'],
  },
];

export const sampleChapters: Chapter[] = [
  {
    id: 'c1-1',
    novelId: '1',
    number: 1,
    title: 'Thiếu Niên Phế Vật',
    content: `Chương 1: Thiếu Niên Phế Vật\n\nÁnh nắng buổi sáng chiếu qua cửa sổ tre, soi rõ căn phòng đơn sơ với đồ đạc thưa thớt. Trên giường gỗ cũ kỹ, một thiếu niên khoảng mười sáu tuổi đang từ từ tỉnh dậy.\n\n"Lâm Phong, ngươi lại ngủ nướng nữa sao? Đã muộn rồi, nhanh chóng đến sân tập!"\n\nTiếng hét vang lên từ bên ngoài khiến thiếu niên giật mình tỉnh hẳn. Lâm Phong - chính là cái tên của thiếu niên này, vội vàng đứng dậy, mặc áo và chạy ra ngoài.\n\nỞ sân tập rộng lớn của gia tộc Lâm, đã có hàng chục thiếu niên đang chăm chỉ tu luyện. Họ hoặc đang đánh quyền, hoặc đang ngồi thiền hấp thụ linh khí thiên địa. Không khí tu luyện vô cùng nghiêm túc.\n\n"Lâm Phong đến rồi! Ha ha, thằng phế vật này lại trễ nữa!"\n\n"Năm năm tu luyện mà vẫn chỉ ở Luyện Thể cảnh tầng một, quả nhiên là phế vật!"\n\nNhững lời chế giễu vang lên khắp nơi. Lâm Phong cắn răng chịu đựng, mắt sáng lên một tia kiên định. Dù bị coi thường, cậu vẫn không từ bỏ.\n\nCậu tìm một góc vắng, bắt đầu tu luyện tâm pháp cơ bản của gia tộc. Nhưng dù cố gắng thế nào, linh khí xung quanh vẫn không chịu đi vào cơ thể cậu.\n\n"Tại sao... Tại sao ta lại không thể tu luyện..."\n\nLâm Phong thở dài, trong lòng đầy tủi thân. Năm năm trước, cậu vốn là thiên tài của gia tộc, nhưng sau một trận trọng thương, kinh mạch bị tổn thương nghiêm trọng, từ đó không thể tu luyện nữa.\n\nTừ thiên tài thành phế vật, sự chênh lệch đó khiến cậu phải chịu đựng vô số ánh mắt khinh thường. Nhưng Lâm Phong không chịu đầu hàng số phận!\n\nĐêm đó, trong khi mọi người đã ngủ, Lâm Phong lại một mình đến sân tập. Dưới ánh trăng, cậu một lần nữa cố gắng tu luyện...\n\nĐột nhiên, một luồng ánh sáng kỳ lạ chiếu xuống từ bầu trời, một chiếc nhẫn cổ rơi đúng vào tay cậu...`,
    publishDate: '2026-04-01',
    views: 234560,
    isVip: false,
    price: 0
  },
  {
    id: 'c1-2',
    novelId: '1',
    number: 2,
    title: 'Nhẫn Cổ Bí Ẩn',
    content: `Chương 2: Nhẫn Cổ Bí Ẩn\n\nLâm Phong nhìn chiếc nhẫn trên tay, mắt đầy ngạc nhiên. Chiếc nhẫn làm bằng chất liệu lạ, khắc những hoa văn cổ xưa mà cậu chưa từng thấy. Ánh sáng dịu dàng từ nhẫn tỏa ra, khiến cậu cảm thấy ấm áp.\n\n"Đây là..."\n\nVừa chạm vào nhẫn, một luồng năng lượng lạ truyền vào cơ thể. Lâm Phong giật mình, định vứt nhẫn ra nhưng đã quá muộn. Chiếc nhẫn tự động đeo vào ngón tay cậu, không thể tháo ra!\n\n"Ha ha ha! Cuối cùng ta cũng tìm được người kế thừa!"\n\nMột giọng nói vang lên trong đầu Lâm Phong. Cậu giật mình nhìn quanh, nhưng không thấy ai cả.\n\n"Đừng tìm đâu, ta ở trong nhẫn này. Ta là Huyền Thiên Tôn, vị đại năng thượng cổ từng xưng bá vũ trụ!"\n\nLâm Phong không tin nổi, nhưng giọng nói tiếp tục:\n\n"Thiếu niên, ngươi có muốn trở thành người mạnh nhất không? Ta có thể giúp ngươi!"\n\nMắt Lâm Phong sáng lên. Đây có phải là cơ hội của cậu?\n\n"Tiền bối, làm sao ngươi có thể giúp ta?"\n\n"Đơn giản thôi. Ta sẽ dạy ngươi tâm pháp tuyệt thế, giúp ngươi tu sửa kinh mạch. Nhưng ngươi phải làm một việc cho ta..."`,
    publishDate: '2026-04-02',
    views: 198340,
    isVip: false,
    price: 0
  },
];

export const genres = [
  { name: 'Tất cả', slug: 'all', icon: '📚' },
  { name: 'Huyền Huyễn', slug: 'huyen-huyen', icon: '✨' },
  { name: 'Tu Tiên', slug: 'tu-tien', icon: '⚔️' },
  { name: 'Ngôn Tình', slug: 'ngon-tinh', icon: '💕' },
  { name: 'Kiếm Hiệp', slug: 'kiem-hiep', icon: '🗡️' },
  { name: 'Đô Thị', slug: 'do-thi', icon: '🏙️' },
  { name: 'Trinh Thám', slug: 'trinh-tham', icon: '🔍' },
  { name: 'Kinh Dị', slug: 'kinh-di', icon: '👻' },
  { name: 'Khoa Học Viễn Tưởng', slug: 'sci-fi', icon: '🚀' },
  { name: 'Phiêu Lưu', slug: 'phieu-luu', icon: '🗺️' },
];

export class MockDatabase {
  static async getAllNovels(): Promise<Novel[]> {
    return novels;
  }

  static async getNovelById(id: string): Promise<Novel | undefined> {
    return novels.find((n) => n.id === id);
  }

  static async getNovelsByGenre(genreSlug: string): Promise<Novel[]> {
    if (genreSlug === 'all') return novels;
    const genre = genres.find(g => g.slug === genreSlug)?.name;
    if (!genre) return [];
    return novels.filter((n) => n.genre.includes(genre));
  }

  static async searchNovels(query: string): Promise<Novel[]> {
    const q = query.toLowerCase();
    return novels.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.author.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  static async getChaptersByNovelId(novelId: string): Promise<Chapter[]> {
    return sampleChapters.filter((c) => c.novelId === novelId);
  }

  static async getChapterById(chapterId: string): Promise<Chapter | undefined> {
    return sampleChapters.find((c) => c.id === chapterId);
  }

  static async getAllGenres() {
    return genres;
  }
}
