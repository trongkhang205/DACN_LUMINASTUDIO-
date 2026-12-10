export interface Novel {
  id: string;
  title: string;
  originalTitle?: string; // [V18-Title] Tên gốc ngoại ngữ cho chế độ Song ngữ / Tên gốc
  author: string;
  coverImage: string;
  description: string;
  genre: string[];
  mainCharacter?: string;
  rating: number;
  ratingCount: number;
  chapters: number;
  views: number;
  status: string | number;
  chapterCount?: number;
  isApproved?: boolean;
  tags: string[];
  type: number; // 0: Novel, 1: Manga
  isVip?: boolean;
  isHot?: boolean;
  isNew?: boolean;
  bookmarkCount?: number;
  commentCount?: number;
  sourceUrl?: string;
  createdAt?: string | Date;
}

export interface Chapter {
  id: string;
  novelId: string;
  number: number;
  title: string;
  content: string;
  contentOriginal?: string;
  isTranslated?: boolean;
  publishDate: string;
  views: number;
  isVip: boolean;
  price: number;
  images?: { url: string; order: number }[];
}
