import { describe, it, expect } from "vitest";
import { scorePage, computeIoU, levenshtein, buildG04PageDeck } from "../../scripts/qa/v43-manga.mjs";

describe("V43 G04 — Manga scorePage(expected, observed) & 30-page deck", () => {
  it("builds 30 labeled pages (10 JA, 10 KO, 10 ZH) with exact 20% holdout split", () => {
    const deck = buildG04PageDeck();
    expect(deck).toHaveLength(30);
    expect(deck.filter((p) => p.lang === "ja")).toHaveLength(10);
    expect(deck.filter((p) => p.lang === "ko")).toHaveLength(10);
    expect(deck.filter((p) => p.lang === "zh")).toHaveLength(10);
    expect(deck.filter((p) => p.split === "holdout")).toHaveLength(6);
  });

  it("matches 1-to-1 by IoU >= 0.5, computes NFC CER, order errors, missed/extra regions, and overflowIds", () => {
    const expected = [
      { id: "e1", x: 100, y: 100, width: 200, height: 100, order: 0, text: "切符を渡して" },
      { id: "e2", x: 100, y: 300, width: 200, height: 100, order: 1, text: "00:17に発車する" },
      { id: "e3", x: 400, y: 500, width: 180, height: 90, order: 2, text: "気をつけて" },
    ];
    const observed = [
      // Matches e2 first (out of reading order!) with 1 char edit & overflowing rendered height
      { id: "o1", x: 105, y: 302, width: 198, height: 98, order: 0, text: "00:17に発車す", renderedWidth: 190, renderedHeight: 120 },
      // Matches e1 second (inversion!) with exact NFC text
      { id: "o2", x: 102, y: 98, width: 196, height: 102, order: 1, text: "切符を渡して", renderedWidth: 180, renderedHeight: 80 },
      // Extra false-positive region (no IoU overlap with e3)
      { id: "o3", x: 10, y: 10, width: 50, height: 40, order: 2, text: "noise" },
    ];

    expect(computeIoU(expected[0], observed[1])).toBeGreaterThan(0.8);
    expect(levenshtein("00:17に発車する", "00:17に発車す")).toBe(1);

    const score = scorePage(expected, observed);
    expect(score.matched).toBe(2);
    expect(score.missed).toEqual(["e3"]);
    expect(score.extra).toEqual(["o3"]);
    expect(score.charEdits).toBe(1);
    expect(score.sourceChars).toBe("切符を渡して".length + "00:17に発車する".length);
    expect(score.orderErrors).toBe(1);
    expect(score.overflowIds).toEqual(["o1"]);
  });

  it("returns cer=null on silent textless pages so empty pages never artificially beautify CER", () => {
    const silent = scorePage([], []);
    expect(silent.matched).toBe(0);
    expect(silent.missed).toEqual([]);
    expect(silent.cer).toBeNull();
  });
});
