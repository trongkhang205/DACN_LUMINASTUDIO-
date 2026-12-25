import { describe, it, expect } from "vitest";
import { resolvePanelQuality, SDXL_MIN_ALIGNED_PIXELS } from "@/lib/studio/panel-quality";

describe("V42 G06 — Chất lượng và thời gian theo khung", () => {
  it("qualityUsesAlignedPixelsAndBudget enforces >= 520,000 aligned pixels and selective Face Detailer", () => {
    const tiny = resolvePanelQuality({
      preset: "quick_draft",
      width: 512,
      height: 512,
      sceneCategory: "character",
    });
    expect(tiny.alignedPixels).toBeGreaterThanOrEqual(SDXL_MIN_ALIGNED_PIXELS);
    expect(tiny.width % 64).toBe(0);
    expect(tiny.height % 64).toBe(0);

    const scenery = resolvePanelQuality({
      preset: "balanced",
      width: 640,
      height: 832,
      sceneCategory: "landscape",
    });
    expect(scenery.quality).toBe("fast");
    expect(scenery.enableFaceDetailer).toBe(false);

    const hug = resolvePanelQuality({
      preset: "balanced",
      width: 640,
      height: 832,
      sceneCategory: "two_person",
      isHeroOrClimax: true,
    });
    expect(hug.quality).toBe("fast");
    expect(hug.enableFaceDetailer).toBe(true);
    expect(hug.alignedPixels).toBeGreaterThanOrEqual(768 * 1024);

    const upgraded = resolvePanelQuality({
      preset: "quick_draft",
      width: 640,
      height: 832,
      sceneCategory: "character",
      authorUpgradeRequested: true,
    });
    expect(upgraded.quality).toBe("ultra");
    expect(upgraded.enableFaceDetailer).toBe(true);
  });
});
