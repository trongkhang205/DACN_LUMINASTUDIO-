import { describe, expect, it } from "vitest";
import {
  BASIC_WIZARD_STEPS,
  STUDIO_ACTION_DEFINITIONS,
  buildCreationRequestPayload,
  createDefaultSharedCreationState,
  estimateCreationImpact,
  listActiveAdvancedOverrides,
  loadStudioExperienceMode,
  resetAdvancedScope,
  saveStudioExperienceMode,
  type SharedCreationState,
} from "@/lib/studio/creation-mode";

describe("V40 G09 · Studio Basic and Advanced Modes (Shared State & Scoped Reset)", () => {
  it("G09.1 & G09.5 produces identical submission payloads across basic and advanced modes when settings are unchanged", () => {
    const shared: SharedCreationState = {
      ...createDefaultSharedCreationState(),
      sourceMode: "one_prompt",
      ideaPrompt: "An bước vào ga tàu lúc 0 giờ 17 trong đêm lũ.",
      comicTitle: "Chuyến tàu lúc 0 giờ 17",
      artStyle: "manhwa_color",
      panelCount: 2,
      targetPages: 3,
      productionMode: "quick_page",
      layoutTemplate: "webtoon_duo_breath",
      selectedCastIds: ["char-an", "char-minh"],
      pageBaseSeed: 778899,
      scriptQualityMode: "local_offline",
      renderQuality: "ultra",
      adaptiveResolution: false,
      environmentAnchorEn: "rainy railway station at 00:17",
    };

    const payloadFromBasic = buildCreationRequestPayload(shared);
    const payloadFromAdvanced = buildCreationRequestPayload({ ...shared });
    expect(payloadFromBasic).toEqual(payloadFromAdvanced);
    expect(payloadFromBasic.pageBaseSeed).toBe(778899);
    expect(payloadFromBasic.lockedCharacterIds).toEqual(["char-an", "char-minh"]);

    // Persistence isolated per userId and defaults to "basic" for newcomers
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(loadStudioExperienceMode(storage, "new-user")).toBe("basic");
    saveStudioExperienceMode(storage, "new-user", "advanced");
    expect(loadStudioExperienceMode(storage, "new-user")).toBe("advanced");
    expect(loadStudioExperienceMode(storage, "other-user")).toBe("basic");
  });

  it("G09.2 defines the 4-step Basic flow and estimates impact in plain Vietnamese without GPU jargon", () => {
    expect(BASIC_WIZARD_STEPS.map((s) => s.id)).toEqual([
      "idea",
      "characters",
      "style_length",
      "preview",
    ]);

    const impact = estimateCreationImpact({
      productionMode: "quick_page",
      panelCount: 2,
      targetPages: 3,
      renderQuality: "fast",
      adaptiveResolution: true,
      projectTitle: "Chuyến tàu lúc 0 giờ 17",
      chapterLabel: "Chap 1",
    });

    expect(impact.totalPanels).toBe(6);
    expect(impact.estTimeLabelVi).toMatch(/phút|giây/i);
    expect(impact.qualityLabelVi).not.toMatch(/DPM\+\+|SDXL|CFG|IP-Adapter|ONNX/i);
    expect(impact.saveDestinationVi).toContain("Chuyến tàu lúc 0 giờ 17");
    expect(impact.saveDestinationVi).toContain("Chap 1");
  });

  it("G09.3 lists active advanced overrides when returning to Basic and supports scoped resets without losing idea or cast", () => {
    const defaults = createDefaultSharedCreationState(100001);
    const customized: SharedCreationState = {
      ...defaults,
      ideaPrompt: "Đoàn tàu dừng trước cầu gãy.",
      selectedCastIds: ["char-an"],
      pageBaseSeed: 424242,
      scriptQualityMode: "local_offline",
      renderQuality: "ultra",
      adaptiveResolution: false,
      environmentAnchorEn: "broken steel bridge in rain",
    };

    const overrides = listActiveAdvancedOverrides(customized, defaults);
    expect(overrides.map((o) => o.scope)).toEqual(
      expect.arrayContaining(["seed", "render", "script", "environment"])
    );
    expect(overrides.some((o) => o.label.includes("424242"))).toBe(true);

    // Scoped reset: only seed resets; idea, cast, renderQuality stay intact!
    const afterSeedReset = resetAdvancedScope(customized, "seed", 100001);
    expect(afterSeedReset.pageBaseSeed).toBe(100001);
    expect(afterSeedReset.ideaPrompt).toBe("Đoàn tàu dừng trước cầu gãy.");
    expect(afterSeedReset.selectedCastIds).toEqual(["char-an"]);
    expect(afterSeedReset.renderQuality).toBe("ultra");

    // Scoped reset: render resets quality + adaptiveResolution, keeps idea + cast + seed
    const afterRenderReset = resetAdvancedScope(customized, "render", 100001);
    expect(afterRenderReset.renderQuality).toBe("fast");
    expect(afterRenderReset.adaptiveResolution).toBe(true);
    expect(afterRenderReset.pageBaseSeed).toBe(424242);
    expect(afterRenderReset.ideaPrompt).toBe("Đoàn tàu dừng trước cầu gãy.");
  });

  it("G09.4 explicitly distinguishes all 6 studio actions (Lưu nháp, Tạo trang, Viết tiếp, Tiếp tục tác vụ, Kết thúc Chap, Xuất bản)", () => {
    const labels = STUDIO_ACTION_DEFINITIONS.map((a) => a.label);
    expect(labels).toEqual([
      "Lưu nháp",
      "Tạo trang",
      "Viết tiếp",
      "Tiếp tục tác vụ",
      "Kết thúc Chap",
      "Xuất bản",
    ]);
    for (const def of STUDIO_ACTION_DEFINITIONS) {
      expect(def.description.length).toBeGreaterThan(10);
    }
  });
});
