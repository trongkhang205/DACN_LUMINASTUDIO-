import { describe, it, expect } from "vitest";
import { tracePanel } from "../../scripts/qa/v42-render-trace.mjs";

describe("V42 G01 — Render trace requested vs effective", () => {
  it("distinguishesRequestedFromActual without inferring 4 steps when Draft omits steps and renderer runs 12", () => {
    const trace = tracePanel(
      {
        prompt: "1girl yellow coat holding brass ticket",
        width: 640,
        height: 832,
        quality: "draft",
        seed: 401714,
        scene_category: "character",
        enable_face_detailer: true,
        reference_image_base64: "AAA",
        ip_adapter_scale: 0.42,
      },
      {
        model: "animagine-xl-4.0",
        steps: 12,
        used_ip_adapter: false,
        faces: [{ x: 100, y: 80, width: 120, height: 120 }],
        faces_refined: 0,
      }
    );

    expect(trace.requested.steps).toBe("unknown");
    expect(trace.effective.steps).toBe(12);
    expect(trace.effective.cfgScale).toBe("unknown");
    expect(trace.warnings).toContain("renderer_dropped_reference_ip_adapter");
    expect(trace.warnings).toContain("face_detailer_requested_but_zero_refined");
  });

  it("flags resolutions below 520,000 pixels after 64-multiple alignment", () => {
    const trace = tracePanel({ width: 512, height: 512, quality: "draft" }, {});
    expect(trace.requested.alignedPixels).toBe(262144);
    expect(trace.warnings).toContain("below_sdxl_520k_floor");
  });
});
