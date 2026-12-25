import { describe, it, expect } from "vitest";
import { slicePromptScriptForPage } from "@/lib/studio/comic-ai";
import {
  buildNegativePrompt,
  compileAnimePrompt,
  detectExplicitScriptPages,
  estimateClipTokens,
  matchCastCharactersForPanel,
} from "@/lib/studio/styles";

const AVATAR_CH1_MARKDOWN_SCRIPT = `TÊN TRUYỆN: Thế Thần Avatar – Ngoại Truyện: Dư Âm Của Tro Và Nước
CHƯƠNG 1: Ngọn Đèn Giữa Mưa Lạnh
Tông màu chủ đạo: Xám xanh lạnh lẽo của mưa, tương phản với ánh cam ấm áp của lò rèn.

### TRANG 1: Mưa Dầm Biên Giới Và Bóng Đèn Lò Rèn
* **Khung 1:** Appa đáp xuống bãi bùn ngoài làng Thổ Quốc giữa màn mưa tầm tã.
* **Khung 2:** Aang nheo mắt nhìn thấy ánh lửa cam từ xưởng rèn cuối làng.

### TRANG 2: Lò Rèn Bí Ẩn Của Ông Lão Hàn
* **Khung 1:** Aang gõ cửa xưởng rèn, Ông lão Hàn ngồi trước lò than rực hồng.
* **Khung 2:** Toph đặt chân xuống đất cảm nhận nhịp tim kỳ lạ của ông Hàn.

### TRANG 3: Ngọn Lửa Không Mang Hận Thù
* **Khung 1:** Katara thủ thế với nước mưa, ông Hàn xòe bàn tay thắp đốm lửa xanh trắng dịu mắt.
* **Khung 2:** Mặt đất rung chuyển, Toph hét lên báo hiệu hai xe tăng Hỏa Quốc xông vào làng.

### TRANG 4: Hai Mặt Của Ngọn Lửa
* **Khung 1:** Đội trưởng Kren chỉ huy hai xe tăng sắt đen bắn lửa đỏ vào đường làng.
* **Khung 2:** Aang tạo cơn lốc Khí thuật phối hợp ông Hàn bẻ cong ngọn lửa cứu dân làng.

### TRANG 5: Bình Minh Sau Cơn Mưa
* **Khung 1:** Sáng hôm sau trời quang mây tạnh, ông Hàn tặng Aang chiếc đèn lồng đồng nhỏ.
* **Khung 2:** Appa cất cánh bay về chân trời đầy nắng, ánh đèn cam vẫn lấp lánh bên dưới.`;

describe("V33 — Multi-page Markdown script slicing & preamble retention", () => {
  it("detects all 5 Markdown ### TRANG N headers cleanly", () => {
    const res = detectExplicitScriptPages(AVATAR_CH1_MARKDOWN_SCRIPT);
    expect(res.sections).toHaveLength(5);
    expect(res.sections.map((s) => s.pageNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(res.preamble).toContain("Thế Thần Avatar");
    expect(res.preamble).toContain("Ngọn Đèn Giữa Mưa Lạnh");
  });

  it("slices each page 1..5 into distinct content while keeping preamble intact", () => {
    const p1 = slicePromptScriptForPage(AVATAR_CH1_MARKDOWN_SCRIPT, 1, 5);
    const p2 = slicePromptScriptForPage(AVATAR_CH1_MARKDOWN_SCRIPT, 2, 5);
    const p4 = slicePromptScriptForPage(AVATAR_CH1_MARKDOWN_SCRIPT, 4, 5);

    expect(p1.hasExplicitPages).toBe(true);
    expect(p1.detectedPages).toBe(5);
    expect(p1.pageText).toContain("Thế Thần Avatar");
    expect(p1.pageText).toContain("TRANG 1");
    expect(p1.pageText).not.toContain("TRANG 2");

    expect(p2.hasExplicitPages).toBe(true);
    expect(p2.pageText).toContain("Thế Thần Avatar");
    expect(p2.pageText).toContain("TRANG 2");
    expect(p2.pageText).toContain("Ông lão Hàn");
    expect(p2.pageText).not.toContain("TRANG 1");
    expect(p2.pageText).not.toContain("TRANG 3");

    expect(p4.pageText).toContain("TRANG 4");
    expect(p4.pageText).toContain("Đội trưởng Kren");
    expect(p1.pageText).not.toBe(p2.pageText);
  });

  it("also recognizes bold **TRANG N:** and plain PAGE N headers", () => {
    const boldScript = `TÊN TRUYỆN: Test\n\n**TRANG 1:** Cảnh mở đầu\n\n**TRANG 2:** Cảnh cao trào`;
    const sliced2 = slicePromptScriptForPage(boldScript, 2, 2);
    expect(sliced2.hasExplicitPages).toBe(true);
    expect(sliced2.detectedPages).toBe(2);
    expect(sliced2.pageText).toContain("Cảnh cao trào");
    expect(sliced2.pageText).not.toContain("Cảnh mở đầu");
  });
});

describe("V33 — 6-character locked cast matching (never drops characters 3..6)", () => {
  const fullCast = [
    { id: "id_kren", name: "Kren", avatarUrl: "/uploads/kren.jpg" },
    { id: "id_toph", name: "Toph", avatarUrl: "/uploads/toph.jpg" },
    { id: "id_sokka", name: "Sokka", avatarUrl: "/uploads/sokka.jpg" },
    { id: "id_katara", name: "Katara", avatarUrl: "/uploads/katara.jpg" },
    { id: "id_han", name: "Ông lão Hàn", avatarUrl: "/uploads/han.jpg" },
    { id: "id_aang", name: "Aang", avatarUrl: "/uploads/aang.jpg" },
  ];

  it("matches Aang and Ông lão Hàn even though they are at indices 4 and 5", () => {
    const matched = matchCastCharactersForPanel(
      fullCast,
      {
        characterIds: ["char_aang"],
        sceneDescriptionVi: "Aang cầm đèn lồng đứng cạnh ông Hàn trước lò rèn rực lửa xanh trắng.",
        bubbles: [{ speaker: "Ông Hàn", text: "Lửa vốn dĩ chỉ là sự sống." }],
      },
      2
    );
    expect(matched.map((c) => c.id)).toEqual(["id_aang", "id_han"]);
  });

  it("matches Katara and Sokka by scene description and dialogue without leaking Kren/Toph", () => {
    const matched = matchCastCharactersForPanel(
      fullCast,
      {
        characterIds: [],
        sceneDescriptionVi: "Katara dùng Thủy thuật gạt nước mưa trong khi Sokka ôm ba lô run cầm cập.",
        bubbles: [{ speaker: "Sokka", text: "Lại mưa nữa rồi!" }],
      },
      2
    );
    expect(matched.map((c) => c.id)).toEqual(["id_sokka", "id_katara"]);
  });

  it("caps per-panel output at 2 for Regional Mask while prioritizing explicit characterIds", () => {
    const matched = matchCastCharactersForPanel(
      fullCast,
      {
        characterIds: ["id_toph", "id_katara"],
        sceneDescriptionVi: "Aang, Katara, Sokka và Toph đứng đối mặt Kren ngoài cổng làng.",
      },
      2
    );
    expect(matched).toHaveLength(2);
    expect(matched.map((c) => c.id)).toEqual(["id_toph", "id_katara"]);
  });
});

describe("V33 — Prompt compiler CLIP budget & anti-distorted-face negative prompt", () => {
  it("keeps character traits inside 72 CLIP tokens during combat panels", () => {
    const compiled = compileAnimePrompt(
      "dynamic shot, young bald airbender monk with glowing blue arrow tattoo on forehead, yellow orange air nomad robe, spinning wooden staff creating wind vortex",
      "anime_modern",
      undefined,
      "male",
      "combat",
      "1boy, fighting",
      "rainy earth kingdom village, warm forge glow"
    );
    expect(estimateClipTokens(compiled)).toBeLessThanOrEqual(75);
    expect(compiled.toLowerCase()).toContain("blue arrow tattoo");
    expect(compiled.toLowerCase()).not.toContain("dutch angle");
  });

  it("includes anti-melted-face negative tags for human character & combat scenes", () => {
    const negCombat = buildNegativePrompt("anime_modern", "male", "combat");
    const negChar = buildNegativePrompt("anime_modern", "male", "character");
    expect(negCombat).toContain("deformed face");
    expect(negCombat).toContain("melted face");
    expect(negChar).toContain("deformed face");
    expect(negChar).toContain("distorted face");
  });
});
