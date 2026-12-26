export type BubbleShape = "oval" | "cloud" | "shout" | "whisper" | "caption" | "sfx";
export type BubbleTail = "none" | "bottom-left" | "bottom-right" | "top-left" | "top-right";

export interface TextBubble {
  id: string;
  x: number; // Tọa độ X theo phần trăm (0..100)
  y: number; // Tọa độ Y theo phần trăm (0..100)
  width: number; // Rộng theo phần trăm (0..100)
  height: number; // Cao theo phần trăm (0..100)
  readingOrder: number; // Thứ tự đọc (1, 2, 3...)
  originalText: string;
  translatedText: string;
  vertical?: boolean;
  fontSize?: number;
  fontFamily?: string;
  textColor?: string;
  backgroundColor?: string;
  bgOpacity?: number; // 0..1 (0 = nền trong suốt cho chữ trên bóng inpainted hoặc SFX)
  strokeColor?: string;
  strokeWidth?: number;
  shape?: BubbleShape;
  tail?: BubbleTail;
  alignment?: "center" | "left" | "right";
  speaker?: string;
  breathCue?: string;
  speakerSide?: "left" | "right" | "center";
  confidence?: number;
  bgColor?: [number, number, number]; // RGB mẫu nền thực tế từ inpainter (để tự đổi chữ trắng/đen & viền)
  inBubble?: boolean; // false = chữ nổi ngoài bong bóng trên nền tranh màu
}

export interface MangaPageResultData {
  id: string;
  jobId: string;
  pageIndex: number;
  faceBoxes?: Pick<TextBubble,'x'|'y'|'width'|'height'>[];
  studioPageId?: string;
  studioPageVersion?: string;
  studioProjectTitle?: string;
  studioChapterId?: string;
  studioChapterLabel?: string;
  studioPageNumber?: number;
  studioProjectId?: string;
  originalUrl: string;
  inpaintedUrl?: string | null;
  finalUrl?: string | null;
  hasPreviousSnapshot?: boolean;
  bubbles: TextBubble[];
  isDirty?: boolean;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "PARTIAL" | "FAILED";
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface MangaTranslationJobData {
  id: string;
  chapterId: string;
  storyId?: string;
  studioProjectId?: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "PARTIAL" | "FAILED";
  totalPages: number;
  donePages: number;
  sourceLang: string; // ja, ko, zh, en
  targetLang: string; // vi
  errorMessage?: string | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
  pageResults?: MangaPageResultData[];
}
