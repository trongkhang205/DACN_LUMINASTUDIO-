import type { GuideRole } from "@/lib/guide/catalog";

export const GUIDE_TOUR_VERSION = "v40.1";

export type GuideTourGoal =
  | "read_translate"
  | "write_novel"
  | "create_comic"
  | "lock_characters"
  | "publish_work";

export interface GuideTourStep {
  id: string;
  title: string;
  description: string;
  sampleNote: string;
  targetSelector: string;
  requiredRole: GuideRole;
  fallbackArticleSlug: string;
  returnPath: string;
}

export interface GuideTourDefinition {
  goal: GuideTourGoal;
  label: string;
  mutatesServerOrGpu: false;
  steps: GuideTourStep[];
}

export const GUIDE_TOURS: GuideTourDefinition[] = [
  {
    goal: "read_translate",
    label: "Lộ trình Đọc & Dịch nhanh",
    mutatesServerOrGpu: false,
    steps: [
      {
        id: "read-step-1-chapter",
        title: "Chuyển chương và mở mục lục",
        description: "Dùng thanh chọn chương ở giữa màn hình để chuyển nhanh chương trước/sau mà không mất vị trí đọc.",
        sampleNote: "Chỉ mô phỏng đọc — không gửi yêu cầu dịch hay tiêu tốn GPU.",
        targetSelector: "#header-chapter-selector",
        requiredRole: "guest",
        fallbackArticleSlug: "doc-dich-nghe",
        returnPath: "/search",
      },
      {
        id: "read-step-2-help",
        title: "Trợ giúp dịch & nghe tại chỗ",
        description: "Bấm biểu tượng dấu hỏi (?) ngay thanh trên cùng để xem nhanh cách đổi ngôn ngữ, đối chiếu bản gốc và phát âm thanh.",
        sampleNote: "Mở hướng dẫn ở tab mới nên không làm gián đoạn quá trình đọc.",
        targetSelector: "[data-testid='reader-help-trigger']",
        requiredRole: "guest",
        fallbackArticleSlug: "doc-dich-nghe",
        returnPath: "/guide/doc-dich-nghe",
      },
    ],
  },
  {
    goal: "write_novel",
    label: "Lộ trình Viết Tiểu Thuyết",
    mutatesServerOrGpu: false,
    steps: [
      {
        id: "novel-step-1-tabs",
        title: "Chọn Xưởng Viết Tiểu Thuyết",
        description: "Dùng thanh công cụ phía trên để chuyển giữa Viết Tiểu Thuyết, Vẽ Truyện Tranh và Đúc Nhân Vật.",
        sampleNote: "Dữ liệu nháp trong các tab được giữ riêng, không tự gọi AI khi chỉ xem hướng dẫn.",
        targetSelector: "[role='tablist']",
        requiredRole: "author",
        fallbackArticleSlug: "tieu-thuyet",
        returnPath: "/create?tab=novel-writer",
      },
      {
        id: "novel-step-2-guide",
        title: "Lưu nháp & viết tiếp giữ mạch",
        description: "Luôn kiểm tra tóm tắt chương trước và bấm Lưu nháp định kỳ; cần chi tiết bấm nút Hướng dẫn ở góc trên.",
        sampleNote: "Không tự tạo dự án hay ghi vào cơ sở dữ liệu trong chế độ hướng dẫn.",
        targetSelector: "[data-testid='create-hub-guide-link']",
        requiredRole: "author",
        fallbackArticleSlug: "tieu-thuyet",
        returnPath: "/create?tab=novel-writer",
      },
    ],
  },
  {
    goal: "create_comic",
    label: "Lộ trình Tạo Truyện Tranh lần đầu",
    mutatesServerOrGpu: false,
    steps: [
      {
        id: "comic-step-1-mode",
        title: "Bắt đầu với chế độ Cơ bản (4 bước)",
        description: "Đi lần lượt Ý tưởng → Nhân vật → Kiểu truyện & Độ dài → Xem trước để biết rõ số khung và thời gian trước khi vẽ.",
        sampleNote: "Xem hướng dẫn hoàn toàn dùng dữ liệu mẫu, 0 tác vụ GPU.",
        targetSelector: "[data-testid='creation-summary-card']",
        requiredRole: "author",
        fallbackArticleSlug: "truyen-tranh",
        returnPath: "/create?tab=prompt-comic",
      },
      {
        id: "comic-step-2-actions",
        title: "Phân biệt Lưu nháp, Tạo trang & Viết tiếp",
        description: "Kiểm tra bảng 6 hành động và huy hiệu nơi lưu để không nhầm nối thêm trang vào Chap cũ với tạo Chap mới.",
        sampleNote: "Bạn có thể chuyển sang Nâng cao bất cứ lúc nào mà không mất đoạn ý tưởng đang nhập.",
        targetSelector: "[data-testid='experience-mode-advanced']",
        requiredRole: "author",
        fallbackArticleSlug: "quan-ly-chap",
        returnPath: "/create?tab=prompt-comic",
      },
      {
        id: "comic-step-3-help",
        title: "Mở trợ giúp mà không mất nháp",
        description: "Bấm biểu tượng (?) hoặc nút Hướng dẫn để mở tài liệu chi tiết trong tab mới bất cứ lúc nào.",
        sampleNote: "Đóng hướng dẫn bằng nút Bỏ qua hoặc phím Esc.",
        targetSelector: "[data-testid='create-hub-help-trigger']",
        requiredRole: "author",
        fallbackArticleSlug: "dung-ai",
        returnPath: "/create?tab=prompt-comic",
      },
    ],
  },
  {
    goal: "lock_characters",
    label: "Lộ trình Đúc & Khóa Nhân Vật",
    mutatesServerOrGpu: false,
    steps: [
      {
        id: "char-step-1-forge",
        title: "Khóa ngoại hình & trang phục trước khi vẽ",
        description: "Mô tả ngắn rõ màu tóc, trang phục và vật phẩm nhận diện rồi khóa ảnh tham chiếu sạch để giữ nhất quán toàn Chap.",
        sampleNote: "Lộ trình chỉ giới thiệu thao tác, không tự sinh ảnh hay khóa nhân vật.",
        targetSelector: "[role='tablist']",
        requiredRole: "author",
        fallbackArticleSlug: "nhan-vat",
        returnPath: "/create?tab=characters",
      },
      {
        id: "char-step-2-guide",
        title: "Cách xử lý khi AI nhầm nhân vật",
        description: "Xem mục Khắc phục lỗi trong bài Nhân vật nếu cần đổi ảnh tham chiếu hoặc tách khung đông người.",
        sampleNote: "Không tiêu tốn VRAM hay thay đổi dự án hiện tại.",
        targetSelector: "[data-testid='create-hub-help-trigger']",
        requiredRole: "author",
        fallbackArticleSlug: "nhan-vat",
        returnPath: "/create?tab=characters",
      },
    ],
  },
  {
    goal: "publish_work",
    label: "Lộ trình Duyệt & Xuất bản",
    mutatesServerOrGpu: false,
    steps: [
      {
        id: "pub-step-1-works",
        title: "Kiểm tra bản nháp tại Kho của tôi",
        description: "Mở tác phẩm để xem đủ số trang, đúng thứ tự khung và sửa bóng thoại qua Phòng Sửa & Dịch trước khi công khai.",
        sampleNote: "Không tự xuất bản tác phẩm khi chạy hướng dẫn.",
        targetSelector: "a[href='/studio?mode=canvas']",
        requiredRole: "author",
        fallbackArticleSlug: "xuat-ban",
        returnPath: "/my-works",
      },
      {
        id: "pub-step-2-create",
        title: "Quay lại Xưởng khi cần nối thêm trang",
        description: "Nếu thiếu trang hoặc Chap rỗng, hệ thống sẽ chặn xuất bản an toàn để bạn bấm Tạo Tác Phẩm Mới / Viết tiếp bổ sung.",
        sampleNote: "Bản nháp luôn được giữ riêng tư cho đến khi bạn xác nhận xuất bản.",
        targetSelector: "a[href='/create']",
        requiredRole: "author",
        fallbackArticleSlug: "xuat-ban",
        returnPath: "/my-works",
      },
    ],
  },
];

export interface PersistedTourState {
  dismissed: boolean;
  completed: boolean;
  lastStepIndex: number;
  updatedAt: number;
}

export function getGuideTourByGoal(goal: GuideTourGoal): GuideTourDefinition {
  return GUIDE_TOURS.find((t) => t.goal === goal) ?? GUIDE_TOURS[0];
}

export function buildTourStorageKey(accountId: string | null | undefined, goal: GuideTourGoal): string {
  const safeAccount = (accountId || "guest").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  return `lumina_guide_tour:${GUIDE_TOUR_VERSION}:${safeAccount}:${goal}`;
}

export function loadTourState(accountId: string | null | undefined, goal: GuideTourGoal): PersistedTourState {
  if (typeof window === "undefined") {
    return { dismissed: false, completed: false, lastStepIndex: 0, updatedAt: 0 };
  }
  try {
    const raw = window.localStorage.getItem(buildTourStorageKey(accountId, goal));
    if (!raw) return { dismissed: false, completed: false, lastStepIndex: 0, updatedAt: 0 };
    const parsed = JSON.parse(raw) as Partial<PersistedTourState>;
    return {
      dismissed: Boolean(parsed.dismissed),
      completed: Boolean(parsed.completed),
      lastStepIndex: typeof parsed.lastStepIndex === "number" && parsed.lastStepIndex >= 0 ? parsed.lastStepIndex : 0,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    };
  } catch {
    return { dismissed: false, completed: false, lastStepIndex: 0, updatedAt: 0 };
  }
}

export function saveTourState(
  accountId: string | null | undefined,
  goal: GuideTourGoal,
  state: PersistedTourState
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(buildTourStorageKey(accountId, goal), JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function shouldAutoShowTour(params: {
  dismissed: boolean;
  completed: boolean;
  isJobRunning: boolean;
}): boolean {
  if (params.isJobRunning) return false;
  if (params.dismissed || params.completed) return false;
  return true;
}

const ROLE_LEVEL: Record<GuideRole, number> = {
  guest: 0,
  reader: 1,
  author: 2,
  admin: 3,
};

export function resolveTourStepPresentation(params: {
  step: GuideTourStep;
  targetFound: boolean;
  userRole: GuideRole;
  viewportWidth: number;
}): {
  mode: "interactive" | "text_fallback";
  reason?: string;
  fallbackArticleSlug: string;
  fallbackHref: string;
} {
  const fallbackHref = `/guide/${params.step.fallbackArticleSlug}`;
  if (ROLE_LEVEL[params.userRole] < ROLE_LEVEL[params.step.requiredRole]) {
    return {
      mode: "text_fallback",
      reason: "Cần đăng nhập đúng vai trò để thao tác trực tiếp; xem hướng dẫn chữ bên dưới.",
      fallbackArticleSlug: params.step.fallbackArticleSlug,
      fallbackHref,
    };
  }
  if (params.viewportWidth < 420) {
    return {
      mode: "text_fallback",
      reason: "Màn hình nhỏ ưu tiên hướng dẫn chữ gọn để không che nút thao tác.",
      fallbackArticleSlug: params.step.fallbackArticleSlug,
      fallbackHref,
    };
  }
  if (!params.targetFound) {
    return {
      mode: "text_fallback",
      reason: "Nút mục tiêu đang ẩn ở trạng thái hiện tại; bạn có thể đọc nhanh hướng dẫn chữ.",
      fallbackArticleSlug: params.step.fallbackArticleSlug,
      fallbackHref,
    };
  }
  return {
    mode: "interactive",
    fallbackArticleSlug: params.step.fallbackArticleSlug,
    fallbackHref,
  };
}
