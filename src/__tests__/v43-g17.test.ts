import { describe, it, expect } from "vitest";
import { runAcceptance } from "../../scripts/qa/v43-acceptance.mjs";

describe("V43 G17 — End-to-End Acceptance Matrix (GO / NO-GO honesty guard)", () => {
  it("returns GO only when every mandatory technical, data, GPU, and real-world human/soak criterion is PASS", () => {
    const go = runAcceptance({
      demosIntact: true,
      technicalGatesAllPass: true,
      openP0P1CodeCount: 0,
      gpuCleanAndSingleFlight: true,
      humanAndFullGpuSoakComplete: true,
    });
    expect(go.decision).toBe("GO");
    expect(go.blockingReasons).toEqual([]);
    expect(go.matrix.every((m) => m.status === "PASS")).toBe(true);
  });

  it("forces NO-GO and names exact packages to reopen when full human/GPU soak is NOT_RUN", () => {
    const nogo = runAcceptance({
      demosIntact: true,
      technicalGatesAllPass: true,
      openP0P1CodeCount: 0,
      gpuCleanAndSingleFlight: true,
      humanAndFullGpuSoakComplete: "NOT_RUN",
    });
    expect(nogo.decision).toBe("NO-GO");
    expect(nogo.blockingReasons).toContain("REAL_HUMAN_EVAL_60MIN_AUDIO_30P_MANGA_50S_STUDIO:NOT_RUN");
    expect(nogo.reopenPackages.length).toBeGreaterThan(0);
  });
});
