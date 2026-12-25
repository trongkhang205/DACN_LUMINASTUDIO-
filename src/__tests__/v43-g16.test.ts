import { describe, it, expect } from "vitest";
import { verifyRecovery, scheduleNextGpuJob } from "../../scripts/qa/v43-recovery.mjs";

describe("V43 G16 — Recovery Verification & Fair Anti-Starvation GPU Scheduler", () => {
  it("confirms clean recovery: 0 changed approved IDs, 0 orphan files, 0 duplicate jobs, 0 GPU overlaps", () => {
    const before = {
      approvedItems: [
        { id: "page-1", digest: "sha-p1" },
        { id: "page-2", digest: "sha-p2" },
      ],
    };
    const after = {
      approvedItems: [
        { id: "page-1", digest: "sha-p1" },
        { id: "page-2", digest: "sha-p2" },
        { id: "page-3", digest: "sha-p3" },
      ],
      referencedFiles: ["uploads/p1.jpg", "uploads/p2.jpg", "uploads/p3.jpg"],
      storedFiles: ["uploads/p1.jpg", "uploads/p2.jpg", "uploads/p3.jpg"],
      jobs: [{ id: "j1", dedupeKey: "proj1:ch1" }],
      gpuSpans: [
        { id: "s1", kind: "renderer", startMs: 0, endMs: 11000, waitMs: 0 },
        { id: "s2", kind: "renderer", startMs: 11200, endMs: 22000, waitMs: 200 },
      ],
    };
    const res = verifyRecovery(before, after);
    expect(res.ok).toBe(true);
    expect(res.changedApprovedIds).toEqual([]);
    expect(res.orphanFiles).toEqual([]);
    expect(res.duplicateJobs).toEqual([]);
    expect(res.gpuOverlaps).toBe(0);
  });

  it("catches mutated approved IDs, orphan files, duplicate jobs, and overlapping GPU spans", () => {
    const res = verifyRecovery(
      { approvedItems: [{ id: "page-1", digest: "sha-p1" }] },
      {
        approvedItems: [{ id: "page-1", digest: "sha-MUTATED" }],
        referencedFiles: ["uploads/p1.jpg"],
        storedFiles: ["uploads/p1.jpg", "uploads/orphan.jpg"],
        jobs: [
          { id: "j1", dedupeKey: "same-key" },
          { id: "j2", dedupeKey: "same-key" },
        ],
        gpuSpans: [
          { id: "a", startMs: 0, endMs: 5000 },
          { id: "b", startMs: 3000, endMs: 7000 },
        ],
      }
    );
    expect(res.ok).toBe(false);
    expect(res.changedApprovedIds).toEqual(["page-1"]);
    expect(res.orphanFiles).toEqual(["uploads/orphan.jpg"]);
    expect(res.duplicateJobs).toEqual(["same-key"]);
    expect(res.gpuOverlaps).toBe(1);
  });

  it("prioritizes urgent audio/reading over fresh render jobs, while aging lifts long-waiting background jobs to prevent starvation", () => {
    const now = 200_000;
    const pickedUrgent = scheduleNextGpuJob(
      [
        { id: "bg-render", kind: "studio_render", enqueuedAtMs: now - 5_000 },
        { id: "urgent-audio", kind: "audio_low_buffer", enqueuedAtMs: now - 1_000 },
      ],
      now
    );
    expect(pickedUrgent?.id).toBe("urgent-audio");

    // After bg-render waits 90s (+90 aging -> 30+90=120 > 100+1), it wins next boundary so it is NEVER starved!
    const pickedAged = scheduleNextGpuJob(
      [
        { id: "bg-render", kind: "studio_render", enqueuedAtMs: now - 90_000 },
        { id: "urgent-audio", kind: "audio_low_buffer", enqueuedAtMs: now - 1_000 },
      ],
      now
    );
    expect(pickedAged?.id).toBe("bg-render");
  });
});
