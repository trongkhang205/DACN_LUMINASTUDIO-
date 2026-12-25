import { describe, it, expect } from "vitest";
import { makePairs } from "../../scripts/qa/v42-compare.mjs";

describe("V42 G02 — Controlled AB/BA comparison pairs", () => {
  it("pairsChangeOneFactor with alternating AB/BA order, same seed, bypassCache and single changed variable", () => {
    const pairs = makePairs(["scene_04", "scene_08", "scene_33"], [401714, 401715], {
      name: "directionPolicy",
      baselineValue: "v40_legacy",
      candidateValue: "v42_direction",
    });

    expect(pairs).toHaveLength(6);
    expect(pairs[0].order).toEqual(["A", "B"]);
    expect(pairs[1].order).toEqual(["B", "A"]);
    expect(pairs[2].order).toEqual(["A", "B"]);

    for (const p of pairs) {
      expect(p.bypassCache).toBe(true);
      expect(Object.keys(p.baseline)).toEqual(["directionPolicy"]);
      expect(Object.keys(p.candidate)).toEqual(["directionPolicy"]);
      expect((p.baseline as Record<string, unknown>).directionPolicy).not.toBe(
        (p.candidate as Record<string, unknown>).directionPolicy
      );
    }
  });
});
