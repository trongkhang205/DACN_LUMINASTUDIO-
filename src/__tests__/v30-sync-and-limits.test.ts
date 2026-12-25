import { describe, expect, it } from "vitest";
import {
  buildCompactContextBrief,
  buildStoryBeatBlueprint,
  CharacterSheetSchema,
} from "@/lib/studio/comic-ai";
import {
  computeFallbackPanelBounds,
  syncCanvasBubblesBackToPanels,
} from "@/lib/studio/page-payload";
import type { TextBubble } from "@/models/mangaStudio";

describe("V30 Two-Way Canvas ↔ Storyboard Bubble Sync", () => {
  it("maps edited canvasBubbles back to the exact panels[i].bubbles using panelBounds", () => {
    const panels = [
      { panelNumber: 1, sceneDescriptionVi: "Cảnh 1", bubbles: [{ speaker: "Dẫn chuyện", text: "Lời cũ 1", x: 8, y: 6, width: 44, height: 16 }] },
      { panelNumber: 2, sceneDescriptionVi: "Cảnh 2", bubbles: [{ speaker: "Lâm Phong", text: "Lời cũ 2", x: 10, y: 10, width: 44, height: 16 }] },
      { panelNumber: 3, sceneDescriptionVi: "Cảnh 3", bubbles: [] },
      { panelNumber: 4, sceneDescriptionVi: "Cảnh 4", bubbles: [] },
    ];
    const bounds = computeFallbackPanelBounds(4, "grid_2x2");
    const editedCanvasBubbles: TextBubble[] = [
      {
        id: "b1",
        x: 6,
        y: 5,
        width: 22,
        height: 8,
        readingOrder: 1,
        originalText: "",
        translatedText: "Lời thoại đã sửa ở Canvas cho Khung 1!",
        shape: "caption",
        speaker: "Dẫn chuyện",
      },
      {
        id: "b2",
        x: 56,
        y: 55,
        width: 24,
        height: 10,
        readingOrder: 2,
        originalText: "",
        translatedText: "Tuyệt chiêu Băng Phách Kiếm — Khung 4!",
        shape: "shout",
        speaker: "Lâm Phong",
      },
    ];

    const synced = syncCanvasBubblesBackToPanels(panels, editedCanvasBubbles, bounds, "grid_2x2");
    expect(synced[0].bubbles).toHaveLength(1);
    expect(synced[0].bubbles?.[0].text).toBe("Lời thoại đã sửa ở Canvas cho Khung 1!");
    expect(synced[1].bubbles).toHaveLength(0);
    expect(synced[3].bubbles).toHaveLength(1);
    expect(synced[3].bubbles?.[0].text).toBe("Tuyệt chiêu Băng Phách Kiếm — Khung 4!");
    expect(synced[3].bubbles?.[0].shape).toBe("shout");
    expect(synced[3].bubbles?.[0].speaker).toBe("Lâm Phong");
  });
});

describe("V30 Unrestricted Detailed Descriptions & Smart Context Compaction", () => {
  it("accepts very long detailed character personality (>3000 chars) in CharacterSheetSchema", () => {
    const longPersonality = "Ngoài lạnh trong nóng, trọng tình nghĩa, từng trải qua đại biến môn phái. ".repeat(50);
    expect(longPersonality.length).toBeGreaterThan(3000);
    const parsed = CharacterSheetSchema.safeParse({
      name: "Lâm Phong",
      alias: "Băng Kiếm Khách",
      role: "Protagonist",
      gender: "male",
      personality: longPersonality,
      catchphrase: "Dù trời sập hôm nay, ta vẫn giữ vững kiếm tâm!",
      appearancePromptEn: "long white hair, sharp amber eyes, black hanfu robe with red trim, glowing ice sword",
    });
    expect(parsed.success).toBe(true);
  });

  it("compacts 15,000-char detailed description cleanly while keeping both opening and closing context", () => {
    const opener = "MỞ ĐẦU QUAN TRỌNG: Kiếm tu Lâm Phong mặc hắc y tóc trắng cầm Băng Phách Kiếm.";
    const middle = " Chi tiết tiểu sử và bối cảnh thế giới mở rộng thêm rất dài.".repeat(260);
    const closer = "KẾT THÚC QUAN TRỌNG: Mục tiêu phá giải cửu trọng tử lôi cổ trận.";
    const full = `${opener}${middle}\n${closer}`;
    expect(full.length).toBeGreaterThan(15000);

    const compact = buildCompactContextBrief(full, 1800);
    expect(compact.length).toBeLessThanOrEqual(1820);
    expect(compact).toContain("MỞ ĐẦU QUAN TRỌNG");
    expect(compact).toContain("KẾT THÚC QUAN TRỌNG");
  });
});

describe("V30 Multi-Panel Story Beat Blueprint (Anti-Repetition for 6-8 Panels)", () => {
  it("generates distinct non-repetitive beats for 6 and 8 panels", () => {
    const bp6 = buildStoryBeatBlueprint(6);
    expect(bp6).toContain("Khung 1");
    expect(bp6).toContain("Khung 6");
    expect(bp6).toContain("Đối thoại căng thẳng");

    const bp8 = buildStoryBeatBlueprint(8);
    expect(bp8).toContain("Khung 1");
    expect(bp8).toContain("Khung 8");
    expect(bp8).toContain("Biến cố bất ngờ");
    // Không có cảnh nào bị yêu cầu lặp combat liên tiếp 4-5 khung
    expect((bp8.match(/\(combat/g) || []).length).toBeLessThanOrEqual(2);
  });
});
