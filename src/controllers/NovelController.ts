import { getChapterText, getStoryTexts } from "@/lib/chapter-translation-cache";
import { prisma } from "@/lib/prisma";
import { cleanNovelContent } from "@/lib/text-preprocessor";
import {
  foldVietnameseText,
  searchAndPaginateStories,
  type PaginatedStorySearchResult,
  type StorySearchOptions,
} from "@/lib/vietnamese-search";

// ═══ [V37] Tối ưu cột select cho Novel Card: bổ sung createdAt, ratingCount & mainCharacter ═══
export const NOVEL_CARD_SELECT = {
  id: true,
  title: true,
  originalTitle: true, // [V18-Title]
  author: true,
  coverImage: true,
  rating: true,
  ratingCount: true,
  mainCharacter: true,
  views: true,
  status: true,
  type: true,
  category: true,
  tags: true,
  createdAt: true,
  _count: {
    select: { chapters: true, bookmarks: true, comments: true }
  }
};

export class NovelController {
  static async getFeaturedNovels(limit: number = 10) {
    const stories = await prisma.story.findMany({
      where: { isApproved: true },
      select: {
         ...NOVEL_CARD_SELECT,
         description: true 
      },
      take: limit,
      orderBy: { views: 'desc' }
    });
    return stories.map(this.mapToNovel);
  }

  static async getPopularNovels(limit: number = 20, type?: 0 | 1) {
    const stories = await prisma.story.findMany({
      where: { isApproved: true, ...(type !== undefined ? { type } : {}) },
      select: {
        ...NOVEL_CARD_SELECT,
        description: true,
      },
      take: limit,
      orderBy: { views: 'desc' }
    });
    return stories.map((s) => ({
      ...this.mapToNovel(s),
      description: (s.description || '').slice(0, 260),
    }));
  }

  static async getRecentUpdates(limit: number = 20, type?: 0 | 1) {
    const stories = await prisma.story.findMany({
      where: { isApproved: true, status: 0, ...(type !== undefined ? { type } : {}) }, // 0: Đang cập nhật
      select: NOVEL_CARD_SELECT,
      take: limit,
      orderBy: { createdAt: 'desc' }
    });
    return stories.map(this.mapToNovel);
  }

  static async getCompletedNovels(limit: number = 10) {
    const stories = await prisma.story.findMany({
      where: { isApproved: true, status: 1 }, // 1: Hoàn thành
      select: NOVEL_CARD_SELECT,
      take: limit,
      orderBy: { createdAt: 'desc' }
    });
    return stories.map(this.mapToNovel);
  }

  static mapStoryToNovel(s: any) {
    return NovelController.mapToNovel(s);
  }

  private static mapToNovel(s: any) {
    return {
      id: s.id,
      title: s.title,
      originalTitle: s.originalTitle || undefined,
      author: s.author || '',
      coverImage: s.coverImage || '',
      description: s.description || '',
      genre: s.category ? s.category.split(',').map((c: string) => c.trim()).filter(Boolean) : [],
      mainCharacter: s.mainCharacter || 'Đang cập nhật',
      rating: s.rating ?? 0,
      ratingCount: s.ratingCount || 0,
      chapters: s._count?.chapters ?? 0,
      bookmarkCount: s._count?.bookmarks ?? 0,
      commentCount: s._count?.comments ?? 0,
      views: s.views ?? 0,
      status: s.status === 1 ? 'Hoàn thành' : 'Đang cập nhật',
      tags: s.tags ? s.tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
      type: s.type ?? 0,
      createdAt: s.createdAt ? (s.createdAt instanceof Date ? s.createdAt.toISOString() : s.createdAt) : undefined,
    };
  }

  static async getAllNovels(limit: number = 50) {
    const stories = await prisma.story.findMany({
      where: { isApproved: true },
      select: NOVEL_CARD_SELECT,
      take: limit,
      orderBy: { createdAt: 'desc' }
    });
    return stories.map(this.mapToNovel);
  }

  static async getNovelById(id: string, onlyApproved: boolean = true) {
    const s = await prisma.story.findFirst({ 
      where: { 
        id,
        ...(onlyApproved ? { isApproved: true } : {})
      },
      include: {
        _count: {
          select: { chapters: true, bookmarks: true, comments: true }
        }
      }
    });
    if (!s) return undefined;
    return {
      id: s.id,
      title: s.title,
      originalTitle: s.originalTitle || undefined,
      author: s.author || '',
      coverImage: s.coverImage || '',
      description: cleanNovelContent(s.description || ''),
      genre: s.category ? s.category.split(',').map((c: string) => c.trim()).filter(Boolean) : [],
      mainCharacter: s.mainCharacter || 'Đang cập nhật',
      rating: s.rating,
      ratingCount: s.ratingCount,
      chapters: s._count?.chapters || 0,
      bookmarkCount: s._count?.bookmarks || 0,
      commentCount: s._count?.comments || 0,
      views: s.views,
      status: s.status === 1 ? 'Hoàn thành' : 'Đang cập nhật',
      tags: s.tags ? s.tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
      type: s.type,
      sourceUrl: s.sourceUrl || '',
      isApproved: s.isApproved,
      createdAt: s.createdAt ? s.createdAt.toISOString() : undefined,
    };
  }

  // ═══ [V18-GĐ1] Giới hạn cache theo thể loại <= 50 mục + select cột nhẹ + phân trang take: 48 (chống OOM) ═══
  private static genreNovelsCache = new Map<string, { data: any[]; timestamp: number }>();
  private static GENRE_CACHE_TTL = 1000 * 60 * 2; // 2 minutes
  private static GENRE_CACHE_MAX = 50;

  static async getNovelsByGenre(genreSlug: string) {
    const cleanSlug = (genreSlug || '').trim().slice(0, 80);
    const now = Date.now();
    const hit = this.genreNovelsCache.get(cleanSlug);
    if (hit && now - hit.timestamp < this.GENRE_CACHE_TTL) {
      return hit.data;
    }

    if (cleanSlug === 'all') return this.getAllNovels();

    const genres = await this.getAllGenres();
    const targetGenre = genres.find((g) => g.slug === cleanSlug);
    const genreName = targetGenre ? targetGenre.name : cleanSlug;

    const stories = await prisma.story.findMany({
      where: {
        isApproved: true,
        category: { contains: genreName },
      },
      select: NOVEL_CARD_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 48,
    });

    const result = stories.map((s) => this.mapToNovel(s));

    if (targetGenre || result.length > 0) {
      if (this.genreNovelsCache.size >= this.GENRE_CACHE_MAX) {
        const oldest = this.genreNovelsCache.keys().next().value;
        if (oldest) this.genreNovelsCache.delete(oldest);
      }
      this.genreNovelsCache.set(cleanSlug, { data: result, timestamp: Date.now() });
    }
    return result;
  }

  static invalidateCaches() {
    this.genreCache = null;
    this.genreNovelsCache.clear();
  }

  static async searchNovelsPaginated(
    options: StorySearchOptions
  ): Promise<PaginatedStorySearchResult<ReturnType<typeof NovelController.mapStoryToNovel>>> {
    const stories = await prisma.story.findMany({
      where: {
        isApproved: true,
        ...(options.status === 0 || options.status === 1 ? { status: options.status } : {}),
      },
      select: NOVEL_CARD_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const mapped = stories.map((s) => this.mapToNovel(s));
    return searchAndPaginateStories(mapped, options);
  }

  static async searchNovels(query: string) {
    const cleanQ = (query || '').trim().slice(0, 100);
    if (!foldVietnameseText(cleanQ)) return [];
    const res = await this.searchNovelsPaginated({
      query: cleanQ,
      sort: 'views',
      page: 1,
      pageSize: 24,
    });
    return res.items;
  }

  static async getChaptersByNovelId(novelId: string) {
    const chapters = await getStoryTexts(novelId);
    return chapters.map(c => ({
      id: c.id,
      novelId: c.storyId,
      number: c.chapterNumber,
      title: c.title,
      content: cleanNovelContent(c.contentTranslated || c.contentOriginal),
      publishDate: c.createdAt.toISOString(),
      views: c.views,
      isVip: c.isVIP,
      price: c.price
    }));
  }

  static async getChapterListByNovelId(novelId: string) {
    const chapters = await prisma.chapter.findMany({
      where: { storyId: novelId },
      select: {
        id: true,
        chapterNumber: true,
        title: true,
        isVip: true,
        price: true,
        createdAt: true
      },
      orderBy: { chapterNumber: 'asc' }
    });
    return chapters.map(c => ({
      id: c.id,
      number: c.chapterNumber,
      title: c.title,
      isVip: c.isVip,
      price: c.price,
      publishDate: c.createdAt.toISOString(),
    }));
  }

  private static computeChapterContentVersion(
    baseRevision: number,
    images: Array<{ url: string; order: number }>
  ): number {
    if (!images || images.length === 0) return Math.max(0, Math.floor(baseRevision || 0));
    let h = 2166136261 ^ Math.max(0, Math.floor(baseRevision || 0));
    for (const img of images) {
      const token = `${img.order}:${img.url || ""}|`;
      for (let i = 0; i < token.length; i++) {
        h ^= token.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
    }
    return (h >>> 0) % 2_000_000_000;
  }

  static async getChapterById(chapterId: string) {
    const [c,images] = await Promise.all([
      getChapterText(chapterId),
      prisma.chapterImage.findMany({where:{chapterId},orderBy:{order:"asc"},select:{url:true,order:true}}),
    ]);
    if (!c) return undefined;
    return {
      id: c.id,
      novelId: c.storyId,
      number: c.chapterNumber,
      title: c.title,
      // Trả về bản dịch nếu có (đã qua khử trùng rác CSS/Overlay)
      content: cleanNovelContent(c.contentTranslated || c.contentOriginal),
      contentOriginal: c.contentOriginal,
      translatedTitle: c.translatedTitle,
      isTranslated: !!c.contentTranslated, // FLAG cho biết đã dịch hay chưa
      contentVersion: this.computeChapterContentVersion(c.contentRevision ?? 0, images),
      publishDate: c.createdAt.toISOString(),
      views: c.views,
      isVip: c.isVIP,
      price: c.price,
      images
    };
  }

  // Cache for genre data to boost Home Page performance
  private static genreCache: { data: any[], timestamp: number } | null = null;
  private static CACHE_TTL = 1000 * 60 * 5; // 5 minutes

  static async getAllGenres() {
    const now = Date.now();
    if (this.genreCache && (now - this.genreCache.timestamp) < this.CACHE_TTL) {
      return this.genreCache.data;
    }

    const stories = await prisma.story.findMany({
      where: { isApproved: true },
      select: { category: true, type: true }
    });

    const genreData: Record<string, { novelCount: number; mangaCount: number }> = {};
    
    stories.forEach(s => {
      if (s.category) {
        s.category.split(',').forEach(catName => {
          // Normalize name: trim and capitalize first letter of each word
          let name = catName.trim();
          if (!name) return;
          name = name.charAt(0).toUpperCase() + name.slice(1);
          
          if (!genreData[name]) {
            genreData[name] = { novelCount: 0, mangaCount: 0 };
          }
          if (s.type === 1) genreData[name].mangaCount++;
          else genreData[name].novelCount++;
        });
      }
    });

    const iconMap: Record<string, string> = {
      'Huyền huyễn': '✨',
      'Huyền Huyễn': '✨',
      'Kỳ ảo': '🛡️',
      'Võ hiệp': '🗡️',
      'Tình cảm': '🌸',
      'Đô thị': '🏙️',
      'Trò chơi': '🎮',
      'Dị năng': '⚡',
      'Trinh thám': '🔍',
      'Kinh dị': '👻',
      'Xuyên không': '🌀',
      'Hành động': '🔥',
      'Phiêu lưu': '🏹',
    };

    const genresRaw = Object.entries(genreData)
      .filter(([name]) => name !== 'Chưa phân loại' || Object.keys(genreData).length === 1)
      .map(([name, counts]) => ({
        name,
        slug: name.toLowerCase()
          .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
          .replace(/[đĐ]/g, "d")
          .replace(/[^a-z0-9]/g, "-")
          .replace(/-+/g, "-"),
        icon: iconMap[name] || '🏷️',
        ...counts
      }));

    // De-duplicate by slug to prevent React duplicate key errors
    const uniqueGenres: any[] = [];
    const seenSlugs = new Set();
    
    // Add "All" portal
    uniqueGenres.push({ name: 'All Sectors', slug: 'all', icon: '🌌', novelCount: 1, mangaCount: 1 });
    seenSlugs.add('all');

    genresRaw.forEach(g => {
      if (!seenSlugs.has(g.slug)) {
        uniqueGenres.push(g);
        seenSlugs.add(g.slug);
      } else {
        // Merge counts if duplicate slug found
        const existing = uniqueGenres.find(ex => ex.slug === g.slug);
        if (existing) {
          existing.novelCount += g.novelCount;
          existing.mangaCount += g.mangaCount;
        }
      }
    });

    this.genreCache = { data: uniqueGenres, timestamp: Date.now() };
    return uniqueGenres;
  }

  /**
   * Lấy truyện liên quan bằng DB query trực tiếp — tránh N+1 / load toàn bộ vào RAM
   */
  static async getRelatedNovels(novelId: string, category: string, limit: number = 10) {
    // Lấy thể loại đầu tiên để tìm liên quan
    const primaryCategory = category?.split(', ')[0]?.trim();
    if (!primaryCategory) return [];

    const stories = await prisma.story.findMany({
      where: {
        isApproved: true,
        id: { not: novelId },               // Loại bỏ truyện đang xem
        category: { contains: primaryCategory }  // Cùng thể loại chính
      },
      select: NOVEL_CARD_SELECT,
      take: limit,
      orderBy: { views: 'desc' }
    });
    return stories.map(this.mapToNovel);
  }
}

