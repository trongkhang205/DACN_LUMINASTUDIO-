import { describe, expect, it } from "vitest";
import { detectMetaArcPrompt, normalizeArcScriptChunk, parseMetaArcBrief } from "@/lib/studio/arc-planner";
import {
  acquireGpuFocus,
  getGpuFocusStatus,
  isGpuFocusActive,
  releaseGpuFocus,
  renewGpuFocus,
} from "@/lib/studio/gpu-focus";

const AVATAR_4_CHAPTER_PROMPT = `Bạn là một Đạo diễn hình ảnh (Storyboard Artist) và Biên kịch truyện tranh (Comic/Manga Scriptwriter) chuyên nghiệp.

==================================================
1. THÔNG SỐ TỔNG QUAN & PHONG CÁCH
==================================================
- Tên tập truyện: Thế Thần Avatar – Ngoại Truyện: Dư Âm Của Tro Và Nước
- Cấu trúc: 4 Chương hoàn chỉnh (One-shot / Mini-arc khép kín).
- Độ dài mỗi chương: 5 trang. Mỗi trang từ 4 đến 5 khung hình.
- Tông màu & Không khí:
  + Chương 1: Xám xanh lạnh lẽo của mưa dài ngày, tương phản với ánh cam ấm áp của lò rèn.
  + Chương 2: Sương sớm xanh lam nhạt dần chuyển sang đỏ sẫm và xám chì đầy ngột ngạt của trạm luyện kim.
  + Chương 3: Đỏ rực dữ dội của lửa hận thù đối lập hoàn toàn với xanh trắng tinh khiết của lửa bảo vệ và xanh ngọc của băng nước.
  + Chương 4: Vàng mật ong hoàng hôn và xanh chàm sâu thẳm của đêm đầy sao.
- Nhịp điệu: Mở đầu chậm rãi, bí ẩn -> Tăng tốc hành động ở Chương 2 -> Bùng nổ cao trào ở Chương 3 -> Lắng đọng ở Chương 4.

==================================================
2. QUY TẮC NHÂN VẬT & TÍNH CÁCH (BẮT BUỘC GIỮ ĐÚNG)
==================================================
A. Nhóm nhân vật chính (Canon):
- Aang: Lạc quan, giàu lòng trắc ẩn, ghét bạo lực, có nỗi sợ thầm kín với Hỏa thuật.
- Katara: Chín chắn, giàu tình cảm nhưng sắc bén khi bảo vệ nhóm bằng Thủy thuật.
- Sokka: Hài hước, thực tế, lên kế hoạch đột kích và dùng boomerang.
- Toph: Ngang tàng, thẳng thắn, nhìn thế giới bằng cảm nhận địa chấn qua bàn chân trần.

B. Nhân vật mới (OC - Original Character):
- Ông lão Hàn (68 tuổi): Cựu Hỏa thuật sư đào ngũ từ 50 năm trước, dùng ngọn lửa xanh trắng bảo vệ.
- Đội trưởng Kren (65 tuổi): Sư đệ đồng môn cũ của ông Hàn, dùng thanh đao ngắn dẫn lửa đỏ sẫm.

==================================================
3. ĐỀ CƯƠNG CỐT TRUYỆN CHI TIẾT (4 CHƯƠNG)
==================================================
- Chương 1 (Ngọn Đèn Giữa Mưa Lạnh):
  Nhóm Aang đáp Appa xuống ngôi làng biên giới Thổ Quốc đang mưa tầm tã. Họ trú nhờ trong xưởng rèn của ông lão Hàn và cùng đẩy lùi hai xe tăng Hỏa Quốc.

- Chương 2 (Dấu Vết Trên Đỉnh Đồi Sương):
  Chiếc đèn lồng phát tia lửa xanh trắng cầu cứu. Nhóm tới trạm luyện kim cứu ông Hàn khỏi lồng sắt, đối đầu Kren.

- Chương 3 (Khí Của Gió, Lửa Của Tâm):
  Kren giao chiến dữ dội với Aang. Hồi ức 50 năm trước của ông Hàn. Aang và ông Hàn hóa giải cơn sóng lửa thành cột sáng xanh trắng.

- Chương 4 (Ánh Đèn Mang Theo):
  Hoàng hôn thung lũng Bạch Thạch, dựng lại xưởng rèn, khắc vân gió lên đèn lồng và Kren quay bước trở về làng.`;

describe("V32 — Multi-Chapter Arc Planner & Deadlock-Free GPU Focus Mode", () => {
  it("phân loại đúng 3 dạng prompt: 1-Prompt ngắn vs TRANG 1..5 sẵn vs Đề cương 4 chương", () => {
    const shortRes = detectMetaArcPrompt("Kiếm tu tóc trắng phá cổ trận giữa đêm mưa tuyết");
    expect(shortRes.kind).toBe("short_idea");

    const explicitRes = detectMetaArcPrompt(
      "TRANG 1: Mở đầu\nKhung 1: Mưa rơi.\n\nTRANG 2: Lò rèn\nKhung 1: Ánh lửa cam."
    );
    expect(explicitRes.kind).toBe("explicit_pages");
    expect(explicitRes.detectedExplicitPages).toBe(2);

    const metaRes = detectMetaArcPrompt(AVATAR_4_CHAPTER_PROMPT);
    expect(metaRes.kind).toBe("multi_chapter_brief");
    expect(metaRes.detectedChapters).toBe(4);
    expect(metaRes.confidence).toBe("high");
  });

  it("bóc tách chính xác 100% tên truyện, 4 chương, 4 tông màu và 6 nhân vật Canon/OC từ prompt Avatar", () => {
    const plan = parseMetaArcBrief(AVATAR_4_CHAPTER_PROMPT);
    expect(plan.seriesTitle).toContain("Dư Âm Của Tro Và Nước");
    expect(plan.totalChapters).toBe(4);
    expect(plan.pagesPerChapter).toBe(5);
    expect(plan.panelsPerPage).toBe(4);
    expect(plan.chapters).toHaveLength(4);
    expect(plan.chapters[0].title).toContain("Ngọn Đèn Giữa Mưa Lạnh");
    expect(plan.chapters[0].colorToneVi).toContain("lò rèn");
    expect(plan.chapters[2].colorToneVi).toContain("xanh trắng");
    expect(plan.characters.length).toBeGreaterThanOrEqual(6);
    expect(plan.characters.some((c) => c.name.includes("Aang") && c.group === "canon")).toBe(true);
    expect(plan.characters.some((c) => c.name.includes("Ông lão Hàn") && c.group === "oc")).toBe(true);
    expect(plan.characters.some((c) => c.name.includes("Kren") && c.group === "oc")).toBe(true);
  });

  it("GPU Focus Mode: acquire -> chặn user khác -> renew -> release sạch không deadlock", () => {
    // Dọn trạng thái trước test
    releaseGpuFocus({ userId: "u1", forceAdmin: true });
    expect(isGpuFocusActive()).toBe(false);

    const acq = acquireGpuFocus({ userId: "u1", username: "admin", label: "Avatar Chương 1", ttlMs: 60_000 });
    expect(acq.ok).toBe(true);
    expect(isGpuFocusActive()).toBe(true);
    expect(getGpuFocusStatus().lease?.label).toBe("Avatar Chương 1");

    // User thường khác không thể cướp khóa
    const conflict = acquireGpuFocus({ userId: "u2", username: "guest", label: "Other" });
    expect(conflict.ok).toBe(false);

    // Gia hạn hợp lệ
    const ren = renewGpuFocus({ userId: "u1", ttlMs: 90_000 });
    expect(ren.ok).toBe(true);
    expect(ren.status.remainingSec).toBeGreaterThan(60);

    // User khác không được nhả khóa trái phép
    const badRel = releaseGpuFocus({ userId: "u2", forceAdmin: false });
    expect(badRel.ok).toBe(false);
    expect(isGpuFocusActive()).toBe(true);

    // Chủ phiên nhả khóa -> về bình thường ngay
    const rel = releaseGpuFocus({ userId: "u1" });
    expect(rel.ok).toBe(true);
    expect(isGpuFocusActive()).toBe(false);
  });

  it("normalizeArcScriptChunk tự gỡ JSON rò rỉ từ model 4B thành Markdown ### TRANG 1..3 sạch", () => {
    const leaky = `{"TRANG 1": {"Hình ảnh & Hành động": "Mưa rơi trên làng Thổ Quốc.", "Lời thoại / Lời dẫn": "Aang: Lạnh quá!", "SFX": "**ÂM THANH IN ĐẬM** – RÀO RÀO"}}, {"TRANG 2": {"Hình ảnh & Hành động": "Ánh cam lò rèn ông Hàn.", "Lời thoại / Lời dẫn": "Toph: Nhịp tim lạ.", "SFX": "LÁCH TÁCH"}}`;
    const clean = normalizeArcScriptChunk(leaky);
    expect(clean).toContain("### TRANG 1:");
    expect(clean).toContain("### TRANG 2:");
    expect(clean).not.toContain("ÂM THANH IN ĐẬM");
  });
});
