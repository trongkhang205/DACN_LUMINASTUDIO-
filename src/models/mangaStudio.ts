export interface TextBubble {
  id: string;
  x: number; // Tọa độ X (pixel hoặc phần trăm theo ảnh)
  y: number; // Tọa độ Y
  width: number;
  height: number;
  readingOrder: number; // Thứ tự đọc (1, 2, 3...)
  originalText: string;
  translatedText: string;
  fontSize?: number;
  fontFamily?: string;
  textColor?: string;
  backgroundColor?: string;
  alignment?: 'center' | 'left' | 'right';
  confidence?: number;
}

export interface MangaPageResultData {
  id: string;
  jobId: string;
  pageIndex: number;
  originalUrl: string;
  inpaintedUrl?: string | null;
  finalUrl?: string | null;
  bubbles: TextBubble[];
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'PARTIAL' | 'FAILED';
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface MangaTranslationJobData {
  id: string;
  chapterId: string;
  storyId?: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'PARTIAL' | 'FAILED';
  totalPages: number;
  donePages: number;
  sourceLang: string; // ja, ko, zh, en
  targetLang: string; // vi
  errorMessage?: string | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
  pageResults?: MangaPageResultData[];
}
