import { describe, expect, it } from "vitest";
import {
  collectPageAssetUrls,
  parseStudioPagePayload,
  serializeStudioPagePayload,
  StoredPageSnapshot,
} from "@/lib/studio/page-payload";

describe("V31 — Phiên bản dự phòng 1 bước (previousSnapshot v3) & Dọn tệp an toàn", () => {
  it("serialize/parse giữ nguyên previousSnapshot v3 và vẫn tương thích ngược v1/v2", () => {
    const v1 = parseStudioPagePayload(
      JSON.stringify([{ panelNumber: 1, imageUrl: "/api/uploads/studio/p1.jpg", bubbles: [] }])
    );
    expect(v1.panels).toHaveLength(1);
    expect(v1.previousSnapshot).toBeNull();

    const snap: StoredPageSnapshot = {
      title: "Trang 1 (Bản gốc)",
      layoutTemplate: "grid_2x2",
      composedImageUrl: "/api/uploads/studio/composed_v1.jpg",
      rawComposedUrl: "/api/uploads/studio/raw_v1.jpg",
      panels: [
        {
          panelNumber: 1,
          imageUrl: "/api/uploads/studio/panel_1_old.jpg",
          bubbles: [{ speaker: "Lâm Phong", text: "Băng Phách Kiếm ra tay!", x: 10, y: 10, width: 40, height: 15 }],
        },
      ],
      canvasBubbles: [
        {
          id: "b1",
          x: 10,
          y: 10,
          width: 30,
          height: 12,
          readingOrder: 1,
          originalText: "",
          translatedText: "Băng Phách Kiếm ra tay!",
        },
      ],
      panelBounds: [{ panelNumber: 1, xPct: 2, yPct: 2, wPct: 96, hPct: 96 }],
      savedAt: "2026-12-20T15:00:00.000Z",
    };

    const jsonV3 = serializeStudioPagePayload({
      panels: [
        {
          panelNumber: 1,
          imageUrl: "/api/uploads/studio/panel_1_new.jpg",
          bubbles: [{ speaker: "Lâm Phong", text: "Lời thoại đã sửa mới", x: 10, y: 10, width: 40, height: 15 }],
        },
      ],
      rawComposedUrl: "/api/uploads/studio/raw_v2.jpg",
      canvasBubbles: [
        {
          id: "b1",
          x: 10,
          y: 10,
          width: 30,
          height: 12,
          readingOrder: 1,
          originalText: "",
          translatedText: "Lời thoại đã sửa mới",
        },
      ],
      panelBounds: [{ panelNumber: 1, xPct: 2, yPct: 2, wPct: 96, hPct: 96 }],
      previousSnapshot: snap,
    });

    const parsed = parseStudioPagePayload(jsonV3);
    expect(parsed.panels[0]?.bubbles?.[0]?.text).toBe("Lời thoại đã sửa mới");
    expect(parsed.previousSnapshot).not.toBeNull();
    expect(parsed.previousSnapshot?.title).toBe("Trang 1 (Bản gốc)");
    expect(parsed.previousSnapshot?.composedImageUrl).toBe("/api/uploads/studio/composed_v1.jpg");
    expect(parsed.previousSnapshot?.panels[0]?.bubbles?.[0]?.text).toBe("Băng Phách Kiếm ra tay!");
  });

  it("collectPageAssetUrls gom đủ ảnh hiện tại, ảnh nền sạch, ảnh khung và ảnh của previousSnapshot", () => {
    const jsonV3 = serializeStudioPagePayload({
      panels: [{ panelNumber: 1, imageUrl: "/api/uploads/studio/p_cur.jpg" }],
      rawComposedUrl: "/api/uploads/studio/raw_cur.jpg",
      previousSnapshot: {
        composedImageUrl: "/api/uploads/studio/comp_prev.jpg",
        rawComposedUrl: "/api/uploads/studio/raw_prev.jpg",
        panels: [{ panelNumber: 1, imageUrl: "/api/uploads/studio/p_prev.jpg" }],
        canvasBubbles: null,
        panelBounds: null,
        savedAt: "2026-12-20T15:00:00.000Z",
      },
    });

    const all = collectPageAssetUrls("/api/uploads/studio/comp_cur.jpg", jsonV3);
    expect(all).toContain("/api/uploads/studio/comp_cur.jpg");
    expect(all).toContain("/api/uploads/studio/raw_cur.jpg");
    expect(all).toContain("/api/uploads/studio/p_cur.jpg");
    expect(all).toContain("/api/uploads/studio/comp_prev.jpg");
    expect(all).toContain("/api/uploads/studio/raw_prev.jpg");
    expect(all).toContain("/api/uploads/studio/p_prev.jpg");
    expect(all).toHaveLength(6);
  });
});
