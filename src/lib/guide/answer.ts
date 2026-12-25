import { foldVietnameseText } from "@/lib/vietnamese-search";
import {
  GUIDE_ARTICLES,
  type GuideArticle,
  type GuideRole,
  canRoleAccessGuideArticle,
  expandGuideQueryTerms,
  getGuideArticleBySlug,
  isAllowedGuideRoute,
} from "@/lib/guide/catalog";

export type GuideAnswerStatus =
  | "answered"
  | "clarify"
  | "no_guidance"
  | "role_restricted"
  | "feature_disabled";

export interface GuideClarificationOption {
  slug: string;
  label: string;
  prompt: string;
}

export interface GuideAnswerResult {
  status: GuideAnswerStatus;
  summary: string;
  steps: string[];
  recoveryTip: string | null;
  sourceSlug: string | null;
  sourceTitle: string | null;
  articleHref: string | null;
  actionHref: string | null;
  actionLabel: string | null;
  clarificationOptions: GuideClarificationOption[];
  usedGpu: false;
  groundedLocally: true;
}

export interface AnswerGuideQuestionInput {
  question: string;
  userRole?: GuideRole;
  disabledFeatureIds?: string[];
}

const AMBIGUOUS_EXACT_PATTERNS = new Set([
  "tao moi",
  "sua",
  "loi",
  "chap",
  "chuong",
  "luu lai",
  "xem lai",
  "giup",
  "huong dan",
]);

const TOPIC_SIGNAL_WEIGHTS: Record<string, string[]> = {
  "bat-dau": ["bat dau", "du an dau tien", "khong thay du an", "kho cua toi", "chua dang nhap", "vai tro"],
  "doc-dich-nghe": ["ngon ngu", "ban goc", "ocr", "nghe truyen", "audio", "tts", "loa", "doc truyen"],
  "tieu-thuyet": ["tieu thuyet", "dan y", "lap doan", "viet tiep chuong"],
  "nhan-vat": ["nhan vat", "khoa khuon mat", "anh tham chieu", "nham nguoi", "sai trang phuc", "character", "duc va khoa"],
  "truyen-tranh": ["webtoon", "manga comic", "3 phong cach", "1 anh le", "trang ghep", "panel", "15 trang", "du toan"],
  "quan-ly-chap": ["noi them", "5 trang", "tam dung", "tiep tuc tac vu", "checkpoint", "noi chuong", "tao chap moi", "ve tiep"],
  canvas: ["canvas", "bong thoai", "sua thoai", "hoan tac", "undo", "tran khoi", "anh don cu"],
  "dung-ai": ["prompt", "ma seed", "bo cuc", "beat sheet", "bo sot chi tiet"],
  "xuat-ban": ["xuat ban", "cong khai", "duyet ban nhap", "thieu trang", "chap rong", "dang truyen", "sau khi xuat ban"],
  "khac-phuc-su-co": ["gpu", "82 do", "nong", "dich vu ai tat", "het dung luong", "o dia", "hang doi", "oom"],
};

const STOPWORDS = new Set([
  "lam", "sao", "de", "o", "dau", "thi", "va", "voi", "cho", "cua", "co", "khong", "duoc", "nhu", "the", "nao", "la", "mot", "cac", "khi", "bi", "trong", "hay", "muon", "cach",
]);

function buildClarificationForQuery(folded: string): GuideClarificationOption[] {
  const pick = (slugs: string[]): GuideClarificationOption[] =>
    slugs
      .map((s) => getGuideArticleBySlug(s))
      .filter((a): a is GuideArticle => Boolean(a))
      .map((a) => ({
        slug: a.slug,
        label: `${a.group}: ${a.title}`,
        prompt: a.title,
      }));

  if (folded.includes("tao")) return pick(["bat-dau", "truyen-tranh", "tieu-thuyet"]);
  if (folded.includes("sua")) return pick(["canvas", "xuat-ban", "dung-ai"]);
  if (folded.includes("loi")) return pick(["khac-phuc-su-co", "doc-dich-nghe", "canvas"]);
  if (folded.includes("chap") || folded.includes("chuong")) return pick(["quan-ly-chap", "truyen-tranh", "xuat-ban"]);
  return pick(["bat-dau", "quan-ly-chap", "xuat-ban"]);
}

export function answerGuideQuestion(input: AnswerGuideQuestionInput): GuideAnswerResult {
  const role: GuideRole = input.userRole ?? "guest";
  const disabledSet = new Set(input.disabledFeatureIds ?? []);
  const folded = foldVietnameseText(input.question);

  if (!folded || folded.length < 2) {
    return {
      status: "clarify",
      summary: "Bạn hãy mô tả cụ thể hơn thao tác bạn đang cần (ví dụ: nối thêm 5 trang, khóa nhân vật, sửa bóng thoại hoặc khắc phục GPU bận).",
      steps: [],
      recoveryTip: null,
      sourceSlug: null,
      sourceTitle: null,
      articleHref: "/guide",
      actionHref: null,
      actionLabel: null,
      clarificationOptions: buildClarificationForQuery(""),
      usedGpu: false,
      groundedLocally: true,
    };
  }

  if (AMBIGUOUS_EXACT_PATTERNS.has(folded)) {
    return {
      status: "clarify",
      summary: `Câu hỏi "${input.question.trim()}" có thể thuộc nhiều nhóm thao tác khác nhau. Bạn muốn xem hướng dẫn cho mục nào dưới đây?`,
      steps: [],
      recoveryTip: null,
      sourceSlug: null,
      sourceTitle: null,
      articleHref: "/guide",
      actionHref: null,
      actionLabel: null,
      clarificationOptions: buildClarificationForQuery(folded),
      usedGpu: false,
      groundedLocally: true,
    };
  }

  const tokens = folded.split(" ").filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const expanded = expandGuideQueryTerms(input.question);

  const scored = GUIDE_ARTICLES.map((article) => {
    const signals = TOPIC_SIGNAL_WEIGHTS[article.slug] ?? [];
    const hayTitle = foldVietnameseText(article.title);
    const hayGroup = foldVietnameseText(article.group);
    const hayKeywords = foldVietnameseText(article.keywords.join(" "));
    const hayBody = foldVietnameseText(
      `${article.goal} ${article.steps.join(" ")} ${article.recovery.join(" ")}`
    );
    const combined = `${hayTitle} ${hayGroup} ${hayKeywords} ${hayBody}`;

    let score = 0;
    let strongHits = 0;

    const paddedFolded = ` ${folded} `;
    for (const sig of signals) {
      if (paddedFolded.includes(` ${sig} `)) {
        score += 140;
        strongHits += 1;
      }
    }

    if (hayTitle.includes(folded)) {
      score += 120;
      strongHits += 1;
    }

    const hayTitleWords = new Set(hayTitle.split(" "));
    const hayGroupWords = new Set(hayGroup.split(" "));
    const hayBodyWords = new Set(hayBody.split(" "));

    for (const kw of article.keywords) {
      const fkw = foldVietnameseText(kw);
      if (fkw && paddedFolded.includes(` ${fkw} `)) {
        score += 90;
        strongHits += 1;
      }
    }

    let tokenHits = 0;
    let titleOrKeywordHits = 0;
    for (const tk of tokens) {
      if (hayTitleWords.has(tk)) {
        score += 28;
        tokenHits += 1;
        titleOrKeywordHits += 1;
      } else if (hayGroupWords.has(tk)) {
        score += 20;
        tokenHits += 1;
        titleOrKeywordHits += 1;
      } else if (hayBodyWords.has(tk)) {
        score += 8;
        tokenHits += 1;
      }
    }

    for (const term of expanded) {
      if (term === folded || tokens.includes(term)) continue;
      if (hayKeywords.includes(term) || hayTitle.includes(term)) {
        score += 18;
      } else if (combined.includes(term)) {
        score += 6;
      }
    }

    const tokenRatio = tokens.length > 0 ? tokenHits / tokens.length : 0;
    const grounded =
      strongHits > 0 ||
      (titleOrKeywordHits >= 3 && tokenRatio >= 0.7 && score >= 80);

    return { article, score: grounded ? score : 0, strongHits };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      status: "no_guidance",
      summary:
        "Chưa có hướng dẫn trong Lumina Guide cho câu hỏi này. Trợ lý chỉ trả lời dựa trên tài liệu đã duyệt của LuminaNovel và không suy đoán ngoài phạm vi hệ thống.",
      steps: [],
      recoveryTip: "Bạn có thể mở danh mục Lumina Guide để chọn đúng 1 trong 10 nhóm hướng dẫn chính.",
      sourceSlug: null,
      sourceTitle: null,
      articleHref: "/guide",
      actionHref: null,
      actionLabel: null,
      clarificationOptions: [],
      usedGpu: false,
      groundedLocally: true,
    };
  }

  const best = scored[0];
  const second = scored[1];
  if (
    best.strongHits === 0 &&
    second &&
    second.score >= best.score * 0.9 &&
    tokens.length <= 2
  ) {
    return {
      status: "clarify",
      summary: "Yêu cầu của bạn khớp gần như nhau với nhiều chủ đề. Hãy chọn đúng chủ đề bạn đang cần:",
      steps: [],
      recoveryTip: null,
      sourceSlug: null,
      sourceTitle: null,
      articleHref: "/guide",
      actionHref: null,
      actionLabel: null,
      clarificationOptions: scored.slice(0, 3).map((s) => ({
        slug: s.article.slug,
        label: `${s.article.group}: ${s.article.title}`,
        prompt: s.article.title,
      })),
      usedGpu: false,
      groundedLocally: true,
    };
  }

  const article = best.article;

  if (disabledSet.has(article.featureId)) {
    return {
      status: "feature_disabled",
      summary: `Tính năng "${article.group}" (${article.featureId}) hiện đang tắt trên hệ thống nên không có bước thao tác trực tiếp lúc này.`,
      steps: [],
      recoveryTip: "Bạn có thể xem bài tài liệu gốc để tham khảo trước hoặc kiểm tra lại sau khi tính năng được bật.",
      sourceSlug: article.slug,
      sourceTitle: article.title,
      articleHref: `/guide/${article.slug}`,
      actionHref: null,
      actionLabel: null,
      clarificationOptions: [],
      usedGpu: false,
      groundedLocally: true,
    };
  }

  if (!canRoleAccessGuideArticle(role, article)) {
    return {
      status: "role_restricted",
      summary: `Thao tác "${article.title}" yêu cầu đăng nhập tài khoản tác giả hoặc quản trị. Bạn có thể đọc trước tài liệu gốc và đăng nhập để thực hành.`,
      steps: [],
      recoveryTip: "Đăng nhập đúng vai trò trước khi mở liên kết thực hành.",
      sourceSlug: article.slug,
      sourceTitle: article.title,
      articleHref: `/guide/${article.slug}`,
      actionHref: null,
      actionLabel: null,
      clarificationOptions: [],
      usedGpu: false,
      groundedLocally: true,
    };
  }

  const safeActionHref = isAllowedGuideRoute(article.actionHref) ? article.actionHref : null;

  return {
    status: "answered",
    summary: article.goal,
    steps: article.steps.slice(0, 4),
    recoveryTip: article.recovery[0] ?? null,
    sourceSlug: article.slug,
    sourceTitle: article.title,
    articleHref: `/guide/${article.slug}`,
    actionHref: safeActionHref,
    actionLabel: safeActionHref ? article.actionLabel : null,
    clarificationOptions: [],
    usedGpu: false,
    groundedLocally: true,
  };
}
