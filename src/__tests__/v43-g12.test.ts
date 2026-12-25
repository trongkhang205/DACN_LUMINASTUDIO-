import { describe, it, expect } from "vitest";
import { chooseSource, mergeBubbleResults, applyBubbleUpdatesGuarded } from "@/lib/bubble-translation";
import type { SegmentResult } from "@/lib/content-coverage";

describe("V43 G12 — Manga & Studio Bubble Translation Coverage & Source Guards", () => {
  it("chooseSource prefers approved correctedSource, then original, and never silently pivots on intermediate translation", () => {
    expect(
      chooseSource({
        id: "b1",
        order: 0,
        original: "切符を渡して",
        correctedSource: "真鍮の切符を渡して",
        translatedText: "Đưa vé đồng đây",
      })
    ).toBe("真鍮の切符を渡して");

    expect(
      chooseSource({
        id: "b2",
        order: 1,
        original: "切符を渡して",
        translatedText: "Đưa vé đây",
      })
    ).toBe("切符を渡して");

    // When only intermediate translation exists, requires explicit opt-in
    expect(chooseSource({ id: "b3", order: 2, original: "", translatedText: "Chỉ có bản Việt" })).toBe("");
    expect(
      chooseSource({ id: "b3", order: 2, original: "", translatedText: "Chỉ có bản Việt", allowPivotFallback: true })
    ).toBe("Chỉ có bản Việt");
  });

  it("returns PARTIAL with exact 2 missingIds on 3/5 success (cannot mark COMPLETED), and keeps 3 prior IDs intact on retrying 2 missing IDs", () => {
    const bubbles = [
      { id: "b1", originalText: "S1", translatedText: "" },
      { id: "b2", originalText: "S2", translatedText: "" },
      { id: "b3", originalText: "S3", translatedText: "" },
      { id: "b4", originalText: "S4", translatedText: "" },
      { id: "b5", originalText: "S5", translatedText: "" },
    ];
    const pass1Results: SegmentResult[] = [
      { id: "b1", status: "COMPLETE", text: "T1", provider: "ai" },
      { id: "b2", status: "COMPLETE", text: "T2", provider: "ai" },
      { id: "b3", status: "COMPLETE", text: "T3", provider: "ai" },
      { id: "b4", status: "FAILED", reason: "NMT_FAIL" },
      { id: "b5", status: "FAILED", reason: "NMT_FAIL" },
    ];

    const cov = mergeBubbleResults(
      bubbles.map((b, i) => ({ id: b.id, order: i, original: b.originalText })),
      pass1Results
    );
    expect(cov.status).toBe("PARTIAL");
    expect(cov.missingIds).toEqual(["b4", "b5"]);

    const applied1 = applyBubbleUpdatesGuarded({
      currentBubbles: bubbles,
      results: pass1Results,
      requestEditRevision: 1,
      currentEditRevision: 1,
    });
    expect(applied1.status).toBe("PARTIAL");
    expect(applied1.canMarkCompleted).toBe(false);
    expect(applied1.missingIds).toEqual(["b4", "b5"]);

    // Retry ONLY the 2 missing IDs -> keeps T1/T2/T3 intact and completes b4/b5
    const pass2Results: SegmentResult[] = [
      { id: "b1", status: "COMPLETE", text: applied1.bubbles[0].translatedText, provider: "cached" },
      { id: "b2", status: "COMPLETE", text: applied1.bubbles[1].translatedText, provider: "cached" },
      { id: "b3", status: "COMPLETE", text: applied1.bubbles[2].translatedText, provider: "cached" },
      { id: "b4", status: "COMPLETE", text: "T4", provider: "nmt_fallback" },
      { id: "b5", status: "COMPLETE", text: "T5", provider: "nmt_fallback" },
    ];
    const applied2 = applyBubbleUpdatesGuarded({
      currentBubbles: applied1.bubbles,
      results: pass2Results,
      requestEditRevision: 2,
      currentEditRevision: 2,
    });
    expect(applied2.status).toBe("COMPLETE");
    expect(applied2.canMarkCompleted).toBe(true);
    expect(applied2.bubbles.map((b) => b.translatedText)).toEqual(["T1", "T2", "T3", "T4", "T5"]);
  });

  it("rejects late stale response when user manually edited a bubble during flight", () => {
    const manualBubbles = [{ id: "b1", originalText: "S1", translatedText: "Bản sửa tay của biên tập viên" }];
    const staleRes = applyBubbleUpdatesGuarded({
      currentBubbles: manualBubbles,
      results: [{ id: "b1", status: "COMPLETE", text: "Bản AI cũ về muộn" }],
      requestEditRevision: 1,
      currentEditRevision: 2,
    });
    expect(staleRes.applied).toBe(false);
    expect(staleRes.status).toBe("STALE");
    expect(staleRes.bubbles[0].translatedText).toBe("Bản sửa tay của biên tập viên");
  });
});
