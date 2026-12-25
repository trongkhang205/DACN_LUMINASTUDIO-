import { BubbleShape } from "@/models/mangaStudio";

export interface CharacterVariant {
  label: string;
  prompt: string;
  imageUrl: string;
  seed: number;
  provider?: string;
}

export interface StudioCharacterDTO {
  id: string;
  projectId: string;
  userId: string;
  name: string;
  alias?: string | null;
  role: string;
  userPromptVi: string;
  personality?: string | null;
  catchphrase?: string | null;
  appearancePromptEn: string;
  negativePromptEn?: string | null;
  avatarUrl?: string | null;
  variantsJson?: string | null;
  seed: number;
  allowRemix: boolean;
  createdAt: string;
}

export interface StudioComicChapterDTO {
  id: string;
  projectId: string;
  userId: string;
  chapterNumber: number;
  chapterKind: "PROLOGUE" | "MAIN" | "EXTRA" | "SPECIAL" | string;
  arcTitle?: string | null;
  readingMode: "manga_page" | "webtoon_scroll" | string;
  title: string;
  summaryVi?: string | null;
  sourcePromptVi?: string | null;
  colorMood?: string | null;
  plannedPages: number;
  thumbnailUrl?: string | null;
  status: "DRAFT" | "STORYBOARDED" | "RENDERING" | "COMPLETED" | "PUBLISHED" | string;
  continuityLedgerJson?: string | null;
  publishedChapterId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudioComicPageDTO {
  updatedAt?: string;
  id: string;
  projectId: string;
  chapterId?: string | null;
  chapterNumber?: number;
  pageNumber: number;
  title: string;
  sourceChapterId?: string | null;
  sourceExcerpt?: string | null;
  layoutTemplate: string;
  panelsJson: string;
  composedImageUrl?: string | null;
  status: string;
  createdAt: string;
}

export interface StudioNovelChapterDTO {
  id: string;
  projectId: string;
  chapterNumber: number;
  title: string;
  promptVi?: string | null;
  content: string;
  summaryVi?: string | null;
  wordCount: number;
  createdAt: string;
}

export interface StudioProjectDTO {
  id: string;
  userId: string;
  sourceStoryId?: string | null;
  publishedStoryId?: string | null;
  title: string;
  description?: string | null;
  workType?: "COMIC_ADAPTATION" | "COMIC_ORIGINAL" | "NOVEL_ORIGINAL" | "CHARACTER_PACK" | string;
  sourceType?: "NOVEL" | "PROMPT" | "MANUAL" | string;
  artStyle: string;
  coverUrl?: string | null;
  isPublic: boolean;
  views: number;
  likesCount: number;
  createdAt: string;
  updatedAt: string;
  sourceStory?: {
    id: string;
    title: string;
    coverImage?: string | null;
    category?: string | null;
  } | null;
  characters: StudioCharacterDTO[];
  comicChapters?: StudioComicChapterDTO[];
  pages: StudioComicPageDTO[];
  novelChapters?: StudioNovelChapterDTO[];
  _count?: {
    pages?: number;
    comicChapters?: number;
    novelChapters?: number;
    characters?: number;
  };
}

export type ProjectSummary = Omit<StudioProjectDTO,
  "characters" | "comicChapters" | "pages" | "novelChapters" | "userId" | "createdAt" | "likesCount" | "description" | "_count"> & {
  _count: {pages:number; comicChapters:number; characters:number; novelChapters:number};
  rendered:boolean;
  linked:boolean;
};

export interface ImageGenCapabilitiesDTO {
  localComicRenderer: boolean;
  localGpuName?: string;
  localModelName?: string;
  hyperSdReady?: boolean;
  ipAdapterReady?: boolean;
  faceDetectorReady?: boolean;
  healthyWorkerCount?: number;
  comfyuiLocal: boolean;
  cloudflareFlux: boolean;
  geminiConfigured: boolean;
  pollinationsReady: boolean;
}

export interface ScriptBubbleDraft {
  id: string;
  speaker?: string;
  text: string;
  shape: BubbleShape;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComicPanelDraft {
  panelNumber: number;
  aspectRatio: "3:4" | "4:3" | "1:1" | "16:9" | "9:16";
  sceneType?: "character" | "combat" | "object" | "phenomenon" | "scenery" | "creature";
  subjectCountTag?: string;
  cameraShot: string;
  sceneDescriptionVi: string;
  characterIds: string[];
  imagePromptEn: string;
  negativePromptEn: string;
  bubbles: ScriptBubbleDraft[];
  imageUrl?: string | null;
  provider?: string;
  seed?: number;
}
