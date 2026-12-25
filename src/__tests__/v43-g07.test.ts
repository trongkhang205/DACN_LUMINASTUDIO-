import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { checkIntervals, parseGpuGateJsonl } from "../../scripts/qa/v43-load.mjs";

describe("V43 G07 — GPU single-flight checkIntervals(gpuSpans)", () => {
  it("reports maxActive=1 and 0 overlaps for strictly sequential GPU spans", () => {
    const res = checkIntervals([
      { id: "a", kind: "renderer", startMs: 0, endMs: 11000, waitMs: 0 },
      { id: "b", kind: "manga-inference", startMs: 11000, endMs: 14000, waitMs: 4200 },
      { id: "c", kind: "renderer", startMs: 14500, endMs: 25000, waitMs: 1200 },
    ]);
    expect(res.maxActive).toBe(1);
    expect(res.overlaps).toEqual([]);
    expect(res.waitMs).toBe(5400);
    expect(res.maxWaitMs).toBe(4200);
    expect(res.totalActiveMs).toBe(24500);
  });

  it("detects concurrent GPU overlap immediately with maxActive=2", () => {
    const res = checkIntervals([
      { id: "render-1", kind: "renderer", startMs: 1000, endMs: 12000, waitMs: 0 },
      { id: "manga-1", kind: "manga-inference", startMs: 8000, endMs: 15000, waitMs: 0 },
    ]);
    expect(res.maxActive).toBe(2);
    expect(res.overlaps).toHaveLength(1);
    expect(res.overlaps[0].overlapMs).toBe(4000);
  });

  it("parses real gpu_gate jsonl spans cleanly and verifies zero overlap if telemetry exists", () => {
    const sample = path.resolve("backups/service/gpu-7b9c2626-5205-4d85-8fcc-d55f2b19a38c.jsonl");
    if (!fs.existsSync(sample)) return;
    const spans = parseGpuGateJsonl(fs.readFileSync(sample, "utf8"));
    expect(spans.length).toBeGreaterThan(0);
    const res = checkIntervals(spans);
    expect(res.maxActive).toBeLessThanOrEqual(1);
    expect(res.overlaps).toEqual([]);
  });
});
