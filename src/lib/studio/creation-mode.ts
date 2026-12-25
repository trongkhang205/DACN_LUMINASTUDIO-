import type { PageLayoutTemplate } from "./layout-geometry";
import type { StudioProductionMode } from "@/components/studio/ProductionModeSelector";

export type StudioExperienceMode = "basic" | "advanced";
export type BasicWizardStepId = "idea" | "characters" | "style_length" | "preview";
export type AdvancedResetScope = "seed" | "render" | "layout" | "script" | "environment" | "all_advanced";

export interface BasicWizardStep {
  id: BasicWizardStepId;
  order: number;
  title: string;
  shortLabel: string;
  helperVi: string;
}

export const BASIC_WIZARD_STEPS: readonly BasicWizardStep[] = [
  {
    id: "idea",
    order: 1,
    title: "Ý tưởng / Nguồn",
    shortLabel: "1. Ý tưởng",
    helperVi: "Nhập ý tưởng ngắn hoặc chọn chương tiểu thuyết muốn chuyển thể.",
  },
  {
    id: "characters",
    order: 2,
    title: "Nhân vật",
    shortLabel: "2. Nhân vật",
    helperVi: "Chọn các nhân vật đã khóa ngoại hình để giữ đúng khuôn mặt xuyên suốt trang.",
  },
  {
    id: "style_length",
    order: 3,
    title: "Kiểu truyện & Độ dài",
    shortLabel: "3. Kiểu & Độ dài",
    helperVi: "Chọn phong cách vẽ, kiểu đọc (Webtoon / Manga / Từng trang) và số trang dự kiến.",
  },
  {
    id: "preview",
    order: 4,
    title: "Xem trước & Tạo",
    shortLabel: "4. Xem trước",
    helperVi: "Kiểm tra số khung, thời gian ước tính và nơi lưu nháp trước khi bấm tạo.",
  },
] as const;

export interface StudioActionDefinition {
  id: "save_draft" | "create_page" | "append_chapter" | "resume_job" | "finish_chapter" | "publish";
  label: string;
  description: string;
}

export const STUDIO_ACTION_DEFINITIONS: readonly StudioActionDefinition[] = [
  {
    id: "save_draft",
    label: "Lưu nháp",
    description: "Lưu bản đang chỉnh trong nháp riêng của bạn, chưa công khai ra kệ truyện.",
  },
  {
    id: "create_page",
    label: "Tạo trang",
    description: "Sinh kịch bản và vẽ trang truyện mới vào Chap nháp đang chọn.",
  },
  {
    id: "append_chapter",
    label: "Viết tiếp",
    description: "Nối thêm trang mới vào cuối Chap chưa phát hành mà vẫn giữ nguyên các trang cũ.",
  },
  {
    id: "resume_job",
    label: "Tiếp tục tác vụ",
    description: "Chạy tiếp đợt sản xuất đang tạm dừng từ đúng trang chưa lưu, không vẽ lại trang đã xong.",
  },
  {
    id: "finish_chapter",
    label: "Kết thúc Chap",
    description: "Đóng Chap nháp sau khi đủ trang để chuyển sang kiểm tra và sẵn sàng xuất bản.",
  },
  {
    id: "publish",
    label: "Xuất bản",
    description: "Đưa các Chap đã duyệt lên danh mục công khai cho độc giả đọc.",
  },
] as const;

export interface SharedCreationState {
  sourceMode: "one_prompt" | "web" | "custom";
  ideaPrompt: string;
  excerpt: string;
  comicTitle: string;
  artStyle: string;
  panelCount: number;
  targetPages: number;
  productionMode: StudioProductionMode;
  layoutTemplate: PageLayoutTemplate;
  selectedCastIds: string[];
  pageBaseSeed: number;
  scriptQualityMode: "mangaka_hybrid" | "local_offline";
  renderQuality: "draft" | "fast" | "ultra";
  adaptiveResolution: boolean;
  environmentAnchorEn: string;
}

export const DEFAULT_SHARED_SEED = 39205;

export function createDefaultSharedCreationState(defaultSeed = DEFAULT_SHARED_SEED): SharedCreationState {
  return {
    sourceMode: "one_prompt",
    ideaPrompt: "",
    excerpt: "",
    comicTitle: "",
    artStyle: "manhua_xianxia",
    panelCount: 4,
    targetPages: 1,
    productionMode: "quick_page",
    layoutTemplate: "manga_impact_splash",
    selectedCastIds: [],
    pageBaseSeed: defaultSeed,
    scriptQualityMode: "mangaka_hybrid",
    renderQuality: "fast",
    adaptiveResolution: true,
    environmentAnchorEn: "",
  };
}

export interface NormalizedCreationPayload {
  sourceMode: "one_prompt" | "web" | "custom";
  ideaPrompt: string;
  excerpt: string;
  comicTitle: string;
  artStyle: string;
  panelCount: number;
  targetPages: number;
  productionMode: StudioProductionMode;
  layoutTemplate: PageLayoutTemplate;
  lockedCharacterIds: string[];
  pageBaseSeed: number;
  scriptQualityMode: "mangaka_hybrid" | "local_offline";
  renderQuality: "draft" | "fast" | "ultra";
  adaptiveResolution: boolean;
  environmentAnchorEn: string;
}

/**
 * Chuẩn hóa dữ liệu gửi từ cùng 1 trạng thái dùng chung giữa chế độ Cơ bản và Nâng cao:
 * nếu người dùng không đổi thiết lập, hai chế độ luôn trả về cùng 1 payload.
 */
export function buildCreationRequestPayload(state: SharedCreationState): NormalizedCreationPayload {
  return {
    sourceMode: state.sourceMode,
    ideaPrompt: state.ideaPrompt.trim(),
    excerpt: state.excerpt.trim(),
    comicTitle: state.comicTitle.trim(),
    artStyle: state.artStyle,
    panelCount: Math.max(1, Math.min(8, Math.floor(state.panelCount || 4))),
    targetPages: Math.max(1, Math.min(25, Math.floor(state.targetPages || 1))),
    productionMode: state.productionMode,
    layoutTemplate: state.layoutTemplate,
    lockedCharacterIds: Array.from(new Set(state.selectedCastIds.filter(Boolean))),
    pageBaseSeed: Number.isFinite(state.pageBaseSeed)
      ? Math.max(1, Math.floor(state.pageBaseSeed))
      : DEFAULT_SHARED_SEED,
    scriptQualityMode: state.scriptQualityMode,
    renderQuality: state.renderQuality,
    adaptiveResolution: Boolean(state.adaptiveResolution),
    environmentAnchorEn: state.environmentAnchorEn.trim(),
  };
}

export interface ActiveAdvancedOverride {
  scope: Exclude<AdvancedResetScope, "all_advanced">;
  label: string;
}

export function listActiveAdvancedOverrides(
  state: SharedCreationState,
  defaults: SharedCreationState = createDefaultSharedCreationState(state.pageBaseSeed)
): ActiveAdvancedOverride[] {
  const active: ActiveAdvancedOverride[] = [];

  if (Number.isFinite(state.pageBaseSeed) && state.pageBaseSeed !== defaults.pageBaseSeed) {
    active.push({
      scope: "seed",
      label: `Khóa hạt giống ảnh (Seed: ${state.pageBaseSeed})`,
    });
  }

  if (state.scriptQualityMode !== defaults.scriptQualityMode) {
    active.push({
      scope: "script",
      label:
        state.scriptQualityMode === "local_offline"
          ? "Biên kịch chạy nội bộ trên máy (Offline 4B)"
          : "Biên kịch kết hợp trực tuyến",
    });
  }

  if (state.renderQuality !== defaults.renderQuality || state.adaptiveResolution !== defaults.adaptiveResolution) {
    const qText =
      state.renderQuality === "ultra"
        ? "Chất lượng cao nhất"
        : state.renderQuality === "draft"
          ? "Bản nháp nhanh"
          : "Tiêu chuẩn cân bằng";
    const resText = state.adaptiveResolution ? "tự cân bằng theo ô" : "giữ độ nét in ấn mọi ô";
    active.push({
      scope: "render",
      label: `Chất lượng hình ảnh: ${qText} (${resText})`,
    });
  }

  if (state.layoutTemplate !== defaults.layoutTemplate && state.productionMode === "quick_page") {
    active.push({
      scope: "layout",
      label: `Mẫu khung tùy chọn (${state.panelCount} ô)`,
    });
  }

  if (state.environmentAnchorEn.trim()) {
    active.push({
      scope: "environment",
      label: `Bối cảnh cố định: "${state.environmentAnchorEn.trim().slice(0, 48)}"`,
    });
  }

  return active;
}

export function resetAdvancedScope(
  state: SharedCreationState,
  scope: AdvancedResetScope,
  defaultSeed = DEFAULT_SHARED_SEED
): SharedCreationState {
  const defaults = createDefaultSharedCreationState(defaultSeed);
  switch (scope) {
    case "seed":
      return { ...state, pageBaseSeed: defaults.pageBaseSeed };
    case "render":
      return {
        ...state,
        renderQuality: defaults.renderQuality,
        adaptiveResolution: defaults.adaptiveResolution,
      };
    case "layout":
      return {
        ...state,
        panelCount: defaults.panelCount,
        layoutTemplate: defaults.layoutTemplate,
      };
    case "script":
      return { ...state, scriptQualityMode: defaults.scriptQualityMode };
    case "environment":
      return { ...state, environmentAnchorEn: "" };
    case "all_advanced":
      return {
        ...state,
        pageBaseSeed: defaults.pageBaseSeed,
        scriptQualityMode: defaults.scriptQualityMode,
        renderQuality: defaults.renderQuality,
        adaptiveResolution: defaults.adaptiveResolution,
        environmentAnchorEn: "",
      };
  }
}

export function estimateCreationImpact(params: {
  productionMode: StudioProductionMode;
  panelCount: number;
  targetPages: number;
  renderQuality: "draft" | "fast" | "ultra";
  adaptiveResolution: boolean;
  projectTitle?: string | null;
  chapterLabel?: string | null;
}): {
  totalPanels: number;
  estTimeLabelVi: string;
  qualityLabelVi: string;
  saveDestinationVi: string;
} {
  const pages = Math.max(1, Math.floor(params.targetPages || 1));
  const panelsPerPage = Math.max(1, Math.floor(params.panelCount || 4));
  const totalPanels = params.productionMode === "chapter_production" ? pages * 2 : pages * panelsPerPage;

  const secPerPanel =
    params.renderQuality === "draft"
      ? params.adaptiveResolution
        ? 9
        : 11
      : params.renderQuality === "ultra"
        ? params.adaptiveResolution
          ? 18
          : 22
        : params.adaptiveResolution
          ? 14
          : 17;

  const totalSec = totalPanels * secPerPanel;
  const estTimeLabelVi =
    totalSec < 60
      ? `khoảng ${totalSec} giây`
      : `khoảng ${Math.floor(totalSec / 60)} phút${totalSec % 60 >= 15 ? ` ${totalSec % 60} giây` : ""}`;

  const qualityLabelVi =
    params.renderQuality === "draft"
      ? "Vẽ nhanh để duyệt bố cục (có thể nâng nét từng trang sau)"
      : params.renderQuality === "ultra"
        ? "Độ chi tiết cao nhất (vẽ chậm hơn)"
        : "Cân bằng giữa tốc độ và độ sắc nét";

  const proj = (params.projectTitle || "").trim() || "Bộ truyện mới (tự tạo nháp)";
  const chap = (params.chapterLabel || "").trim() || "Chap 1 (Nháp)";
  return {
    totalPanels,
    estTimeLabelVi,
    qualityLabelVi,
    saveDestinationVi: `${proj} · ${chap} (lưu nháp riêng, chưa công khai)`,
  };
}

export function buildExperienceModeStorageKey(userId?: string | null): string {
  const safeUser = (userId || "").trim() || "guest";
  return `lumina_studio_experience_mode_v1:${safeUser}`;
}

export function loadStudioExperienceMode(
  storage: Pick<Storage, "getItem"> | null | undefined,
  userId?: string | null
): StudioExperienceMode {
  if (!storage) return "basic";
  try {
    const raw = storage.getItem(buildExperienceModeStorageKey(userId));
    return raw === "advanced" ? "advanced" : "basic";
  } catch {
    return "basic";
  }
}

export function saveStudioExperienceMode(
  storage: Pick<Storage, "setItem"> | null | undefined,
  userId: string | null | undefined,
  mode: StudioExperienceMode
): void {
  if (!storage) return;
  try {
    storage.setItem(buildExperienceModeStorageKey(userId), mode);
  } catch {
    // ignore storage errors
  }
}
