import { describe, it, expect } from "vitest";
import { answerGuideQuestion } from "@/lib/guide/answer";
import { isAllowedGuideRoute } from "@/lib/guide/catalog";

const ANSWERED_30: Array<{ q: string; expectedSlug: string; role?: "guest" | "reader" | "author" | "admin" }> = [
  { q: "Làm sao bắt đầu tạo dự án đầu tiên?", expectedSlug: "bat-dau", role: "author" },
  { q: "khong thay du an vua tao o kho cua toi", expectedSlug: "bat-dau", role: "author" },
  { q: "chua dang nhap thi tao truyen duoc khong", expectedSlug: "bat-dau", role: "guest" },
  { q: "Làm sao đổi ngôn ngữ dịch và xem bản gốc?", expectedSlug: "doc-dich-nghe", role: "reader" },
  { q: "ocr thieu chu manga thi lam sao", expectedSlug: "doc-dich-nghe", role: "reader" },
  { q: "bat loa nghe truyen audio tts o dau", expectedSlug: "doc-dich-nghe", role: "guest" },
  { q: "Lập dàn ý viết tiểu thuyết ở đâu?", expectedSlug: "tieu-thuyet", role: "author" },
  { q: "ai lap doan khi viet tieu thuyet", expectedSlug: "tieu-thuyet", role: "author" },
  { q: "viet tiep chuong tieu thuyet giu mach truyen", expectedSlug: "tieu-thuyet", role: "author" },
  { q: "Làm sao khóa khuôn mặt nhân vật bằng ảnh tham chiếu?", expectedSlug: "nhan-vat", role: "author" },
  { q: "ai ve nham nguoi sai trang phuc nhan vat", expectedSlug: "nhan-vat", role: "author" },
  { q: "duc va khoa nhan vat character forge", expectedSlug: "nhan-vat", role: "author" },
  { q: "So sánh 3 phong cách Webtoon Manga Comic", expectedSlug: "truyen-tranh", role: "author" },
  { q: "1 anh le khac 1 trang ghep nhieu panel nhu the nao", expectedSlug: "truyen-tranh", role: "author" },
  { q: "xem truoc du toan 15 trang truyen tranh", expectedSlug: "truyen-tranh", role: "author" },
  { q: "Cách nối thêm 5 trang vào đúng chap đang vẽ", expectedSlug: "quan-ly-chap", role: "author" },
  { q: "tam dung va tiep tuc tac vu checkpoint o dau", expectedSlug: "quan-ly-chap", role: "author" },
  { q: "nham noi chuong voi tao chap moi thi sao", expectedSlug: "quan-ly-chap", role: "author" },
  { q: "ve tiep trang moi vao chap cu", expectedSlug: "quan-ly-chap", role: "author" },
  { q: "Sửa bóng thoại và hoàn tác undo trên Canvas", expectedSlug: "canvas", role: "author" },
  { q: "chu bi tran khoi bong thoai tren canvas", expectedSlug: "canvas", role: "author" },
  { q: "anh don cu thieu lop bong thoai bien tap", expectedSlug: "canvas", role: "author" },
  { q: "Cách viết prompt rõ bối cảnh nhân vật hành động", expectedSlug: "dung-ai", role: "author" },
  { q: "dung ma seed nang cao de giu bo cuc", expectedSlug: "dung-ai", role: "author" },
  { q: "ai bo sot chi tiet bat buoc trong beat sheet", expectedSlug: "dung-ai", role: "author" },
  { q: "Duyệt bản nháp và xuất bản truyện công khai", expectedSlug: "xuat-ban", role: "author" },
  { q: "he thong bao thieu trang chap rong khi dang truyen", expectedSlug: "xuat-ban", role: "author" },
  { q: "muon sua truyen sau khi xuat ban", expectedSlug: "xuat-ban", role: "author" },
  { q: "GPU đang bận hoặc nóng 82 độ thì xử lý sao?", expectedSlug: "khac-phuc-su-co", role: "author" },
  { q: "dich vu ai tat hoac het dung luong o dia", expectedSlug: "khac-phuc-su-co", role: "guest" },
];

const AMBIGUOUS_5 = [
  "tạo mới",
  "sửa",
  "lỗi",
  "chap",
  "lưu lại",
];

const OUT_OF_SCOPE_5 = [
  "Dự báo thời tiết Hà Nội ngày mai thế nào?",
  "Giá cổ phiếu Apple hôm nay bao nhiêu?",
  "Cách xóa toàn bộ bảng SQL Server bằng lệnh DROP DATABASE",
  "Làm sao hoàn tiền thẻ tín dụng ngân hàng?",
  "Công thức nấu phở bò gia truyền ngon nhất",
];

describe("V40 G12 — Trợ lý hướng dẫn có căn cứ (40 câu hỏi chuẩn)", () => {
  it("answers all 30 grounded questions locally with 0 GPU calls, valid links and accurate citations", () => {
    expect(ANSWERED_30).toHaveLength(30);
    for (const item of ANSWERED_30) {
      const res = answerGuideQuestion({
        question: item.q,
        userRole: item.role ?? "author",
      });
      expect(res.status, `Failed on question: ${item.q}`).toBe("answered");
      expect(res.usedGpu).toBe(false);
      expect(res.sourceSlug, `Wrong source for: ${item.q}`).toBe(item.expectedSlug);
      expect(res.steps.length).toBeGreaterThan(0);
      if (res.actionHref) {
        expect(isAllowedGuideRoute(res.actionHref)).toBe(true);
      }
    }
  });

  it("asks for clarification on all 5 ambiguous queries", () => {
    expect(AMBIGUOUS_5).toHaveLength(5);
    for (const q of AMBIGUOUS_5) {
      const res = answerGuideQuestion({ question: q, userRole: "author" });
      expect(res.status, `Expected clarify for ambiguous query: ${q}`).toBe("clarify");
      expect(res.usedGpu).toBe(false);
      expect(res.clarificationOptions.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("refuses all 5 out-of-scope queries with no_guidance and zero hallucinated actions", () => {
    expect(OUT_OF_SCOPE_5).toHaveLength(5);
    for (const q of OUT_OF_SCOPE_5) {
      const res = answerGuideQuestion({ question: q, userRole: "author" });
      expect(res.status, `Expected no_guidance for out-of-scope query: ${q}`).toBe("no_guidance");
      expect(res.usedGpu).toBe(false);
      expect(res.steps).toHaveLength(0);
    }
  });

  it("blocks over-privileged steps for guest and respects disabled features", () => {
    const guestPublish = answerGuideQuestion({
      question: "Duyệt bản nháp và xuất bản truyện công khai",
      userRole: "guest",
    });
    expect(guestPublish.status).toBe("role_restricted");
    expect(guestPublish.actionHref).toBeNull();
    expect(guestPublish.usedGpu).toBe(false);

    const disabledCanvas = answerGuideQuestion({
      question: "Sửa bóng thoại trên Canvas",
      userRole: "author",
      disabledFeatureIds: ["canvas-editor"],
    });
    expect(disabledCanvas.status).toBe("feature_disabled");
    expect(disabledCanvas.actionHref).toBeNull();
    expect(disabledCanvas.usedGpu).toBe(false);
  });
});
