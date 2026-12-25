export type StudioWorkType =
  | "COMIC_ADAPTATION"
  | "COMIC_ORIGINAL"
  | "NOVEL_ORIGINAL"
  | "CHARACTER_PACK";

export type StudioSourceType = "NOVEL" | "PROMPT" | "MANUAL";

export interface WorkTypeMeta {
  id: StudioWorkType;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
}

export const STUDIO_WORK_TYPES: WorkTypeMeta[] = [
  {
    id: "COMIC_ADAPTATION",
    label: "Truyện Tranh Chuyển Thể",
    shortLabel: "TT Chuyển Thể",
    description: "Truyện tranh được chuyển thể từ tiểu thuyết trên web hoặc văn bản có sẵn.",
    badgeClass: "bg-pink-600 text-white",
  },
  {
    id: "COMIC_ORIGINAL",
    label: "Truyện Tranh Tự Sáng Tác",
    shortLabel: "TT Tự Làm",
    description: "Truyện tranh gốc do độc giả tự lên ý tưởng từ 1 câu Prompt.",
    badgeClass: "bg-purple-600 text-white",
  },
  {
    id: "NOVEL_ORIGINAL",
    label: "Truyện Chữ Tự Làm",
    shortLabel: "Truyện Chữ AI",
    description: "Tiểu thuyết chữ sáng tác từ Prompt bằng lumina-story:4b hoặc tự viết tay.",
    badgeClass: "bg-blue-600 text-white",
  },
  {
    id: "CHARACTER_PACK",
    label: "Bộ Nhân Vật (OC)",
    shortLabel: "Nhân Vật",
    description: "Hồ sơ nhân vật tự thiết kế, khóa ngoại hình và chia sẻ Remix.",
    badgeClass: "bg-emerald-600 text-white",
  },
];

export function getWorkTypeMeta(workType?: string | null): WorkTypeMeta {
  return (
    STUDIO_WORK_TYPES.find((w) => w.id === workType) || STUDIO_WORK_TYPES[1]
  );
}

export function inferProjectWorkType(project: {
  workType?: string | null;
  sourceStoryId?: string | null;
  pages?: unknown[];
  novelChapters?: unknown[];
  characters?: unknown[];
}): StudioWorkType {
  if (
    project.workType === "COMIC_ADAPTATION" ||
    project.workType === "COMIC_ORIGINAL" ||
    project.workType === "NOVEL_ORIGINAL" ||
    project.workType === "CHARACTER_PACK"
  ) {
    return project.workType;
  }
  if (project.sourceStoryId) return "COMIC_ADAPTATION";
  if ((project.novelChapters?.length || 0) > 0 && (project.pages?.length || 0) === 0) {
    return "NOVEL_ORIGINAL";
  }
  if ((project.characters?.length || 0) > 0 && (project.pages?.length || 0) === 0) {
    return "CHARACTER_PACK";
  }
  return "COMIC_ORIGINAL";
}

export const NOVEL_WRITER_GENRES = [
  "Tiên Hiệp / Kiếm Hiệp",
  "Huyền Huyễn / Dị Giới",
  "Đô Thị / Hệ Thống",
  "Học Đường / Đời Thường",
  "Cyberpunk / Sci-Fi",
  "Trinh Thám / Kinh Dị",
  "Ngôn Tình / Cổ Đại",
] as const;

export const NOVEL_PROMPT_INSPIRATIONS = [
  {
    label: "Phế vật kiếm tông thức tỉnh",
    genre: "Tiên Hiệp / Kiếm Hiệp",
    prompt:
      "Lâm Dạ bị trục xuất khỏi Thanh Vân Kiếm Tông trong đêm mưa tuyết vì đan điền vỡ nát, nhưng thanh cổ kiếm rỉ sét sau lưng bỗng phát sáng mở ra truyền thừa Kiếm Đế nghìn năm.",
  },
  {
    label: "Cửa tiệm ký ức nửa đêm",
    genre: "Đô Thị / Hệ Thống",
    prompt:
      "Giữa con hẻm cũ Sài Gòn chỉ mở cửa sau 12 giờ đêm có một tiệm sách kỳ lạ cho phép khách đổi một ký ức đau buồn lấy một cơ hội quay ngược 24 giờ.",
  },
  {
    label: "Thợ săn hầm ngục cấp F",
    genre: "Huyền Huyễn / Dị Giới",
    prompt:
      "Hạ Minh là người khuân vác cấp F bị đồng đội bỏ mặc trong hầm ngục cấp S, trước khoảnh khắc sinh tử cậu nghe thấy giọng nói lạnh lùng của Hệ Thống Bóng Đêm kích hoạt.",
  },
] as const;
