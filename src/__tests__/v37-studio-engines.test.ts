import { describe, it, expect } from "vitest";
import { computePanelLayout } from "@/lib/studio/layout-geometry";
import { syncCanvasBubblesBackToPanels } from "@/lib/studio/page-payload";
import { auditAndPolishMangakaBubbles, extractJsonObject } from "@/lib/studio/comic-ai";
import { matchCastCharactersForPanel } from "@/lib/studio/styles";

describe("V37 Phase 4 — Studio Layout Geometry, Sync, Cast & JSON Parser", () => {
  it("computes consistent panel rects and percentage bounds across all 8 layouts", () => {
    const layouts = [
      "single",
      "webtoon_vertical",
      "grid_2x2",
      "grid_3x2",
      "manga_dynamic",
      "manga_establishing",
      "manga_impact_splash",
      "manga_dialogue_rhythm",
    ] as const;

    for (const tpl of layouts) {
      const count = tpl === "single" ? 1 : tpl === "grid_3x2" ? 6 : 4;
      const res = computePanelLayout(count, tpl);
      expect(res.rects).toHaveLength(count);
      expect(res.panelBounds).toHaveLength(count);
      for (const b of res.panelBounds) {
        expect(b.xPct).toBeGreaterThanOrEqual(0);
        expect(b.yPct).toBeGreaterThanOrEqual(0);
        expect(b.wPct).toBeGreaterThan(10);
        expect(b.hPct).toBeGreaterThan(10);
        expect(b.xPct + b.wPct).toBeLessThanOrEqual(100.1);
        expect(b.yPct + b.hPct).toBeLessThanOrEqual(100.1);
      }
    }
  });

  it("maps edited canvas bubbles back to the exact rendered panel when one panel is unrendered", () => {
    const panels = [
      { panelNumber: 1, imageUrl: "/uploads/studio/u/p1.jpg", bubbles: [] },
      { panelNumber: 2, imageUrl: null, bubbles: [{ speaker: "Kael", text: "Giữ nguyên nháp", x: 10, y: 10, width: 40, height: 15 }] },
      { panelNumber: 3, imageUrl: "/uploads/studio/u/p3.jpg", bubbles: [] },
    ];
    const bounds = computePanelLayout(2, "webtoon_vertical").panelBounds;
    const synced = syncCanvasBubblesBackToPanels(
      panels,
      [
        {
          id: "b1",
          x: bounds[0].xPct + 5,
          y: bounds[0].yPct + 5,
          width: 30,
          height: 10,
          readingOrder: 1,
          originalText: "",
          translatedText: "Lời thoại khung 1",
          fontSize: 14,
          alignment: "center",
          textColor: "#0f172a",
          backgroundColor: "#ffffff",
          shape: "oval",
          speaker: "Kael",
        },
        {
          id: "b2",
          x: bounds[1].xPct + 5,
          y: bounds[1].yPct + 5,
          width: 30,
          height: 10,
          readingOrder: 2,
          originalText: "",
          translatedText: "Lời thoại khung 3",
          fontSize: 14,
          alignment: "center",
          textColor: "#0f172a",
          backgroundColor: "#ffffff",
          shape: "whisper",
          speaker: "Sera",
        },
      ],
      bounds,
      "webtoon_vertical"
    );

    expect(synced[0].bubbles?.[0]?.text).toBe("Lời thoại khung 1");
    expect(synced[1].bubbles?.[0]?.text).toBe("Giữ nguyên nháp");
    expect(synced[2].bubbles?.[0]?.text).toBe("Lời thoại khung 3");
    expect(synced[2].bubbles?.[0]?.shape).toBe("whisper");
  });

  it("extracts valid JSON even when LLM appends trailing prose containing braces", () => {
    const noisy = `Đây là kết quả:\n{"title":"Phá Vây","panels":[{"panelNumber":1}]}\nGhi chú thêm: {không phải JSON hợp lệ}`;
    const parsed = extractJsonObject(noisy);
    expect(parsed).toEqual({ title: "Phá Vây", panels: [{ panelNumber: 1 }] });
  });

  it("avoids single-word Vietnamese collision when two characters share the same last token", () => {
    const cast = [
      { id: "c1", name: "Lâm Phong", avatarUrl: "/uploads/lp.jpg" },
      { id: "c2", name: "Hàn Phong", avatarUrl: "/uploads/hp.jpg" },
    ];
    const matched = matchCastCharactersForPanel(
      cast,
      {
        characterIds: [],
        sceneDescriptionVi: "Hàn Phong rút kiếm lao tới giữa mưa tuyết.",
        bubbles: [{ speaker: "Hàn Phong", text: "Đứng lại!" }],
      },
      2
    );
    expect(matched.map((c) => c.id)).toEqual(["c2"]);
  });

  it("audits duplicate speakers after dialogue polish using combined cast", () => {
    const audited = auditAndPolishMangakaBubbles(
      [
        {
          panelNumber: 1,
          aspectRatio: "3:4",
          sceneType: "character",
          subjectCountTag: "2people",
          cameraShot: "Medium shot",
          sceneDescriptionVi: "Kael đối mặt với Vex",
          characterIds: ["id_kael", "id_vex"],
          imagePromptEn: "kael facing vex",
          negativePromptEn: "",
          isSilentPanel: false,
          combatPhase: null,
          facingDirection: "right",
          physicalStateVi: "",
          bubbles: [
            { id: "b1", speaker: "Kael", text: "Ngươi tới muộn rồi.", shape: "oval", breathCue: "normal", speakerSide: "left", x: 5, y: 5, width: 40, height: 15 },
            { id: "b2", speaker: "Kael", text: "Vừa kịp lúc kết liễu ngươi.", shape: "shout", breathCue: "shout_impact", speakerSide: "left", x: 50, y: 70, width: 40, height: 15 },
          ],
        },
      ],
      [
        { id: "id_kael", name: "Kael" },
        { id: "id_vex", name: "Vex" },
      ]
    );
    expect(audited[0].bubbles[0].speaker).toBe("Kael");
    expect(audited[0].bubbles[1].speaker).toBe("Vex");
    expect(audited[0].bubbles[1].speakerSide).toBe("right");
  });
});
