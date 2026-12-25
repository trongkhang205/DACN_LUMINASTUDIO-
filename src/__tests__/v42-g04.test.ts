import { describe, it, expect } from "vitest";
import { buildPlan, changeCount, planFits, totalPanels } from "@/lib/studio/page-plan";
import { suggestRhythm, type RhythmBeat } from "@/lib/studio/panel-rhythm";

describe("V42 G04 — Bố cục theo nhịp và quyền khóa tác giả", () => {
  it("respectsStyleLocksAndBudget on 15-page Webtoon (3 single / 9 duo / 3 trio = 30 panels) and validates planFits", () => {
    const sheet = {
      totalPlannedPages: 15,
      scenes: [
        { sceneIndex: 1, pageStart: 1, pageEnd: 5, heroSplashPage: 1 },
        { sceneIndex: 2, pageStart: 6, pageEnd: 10, heroSplashPage: 8 },
        { sceneIndex: 3, pageStart: 11, pageEnd: 15, heroSplashPage: 15 },
      ],
    };
    const beats: RhythmBeat[] = [
      { pageIndex: 1, kind: "opening" },
      { pageIndex: 2, kind: "dialogue" },
      { pageIndex: 3, kind: "action" },
      { pageIndex: 4, kind: "dialogue" },
      { pageIndex: 5, kind: "dialogue" },
      { pageIndex: 6, kind: "action" },
      { pageIndex: 7, kind: "dialogue" },
      { pageIndex: 8, kind: "climax" },
      { pageIndex: 9, kind: "dialogue" },
      { pageIndex: 10, kind: "dialogue" },
      { pageIndex: 11, kind: "action" },
      { pageIndex: 12, kind: "dialogue" },
      { pageIndex: 13, kind: "dialogue" },
      { pageIndex: 14, kind: "dialogue" },
      { pageIndex: 15, kind: "ending" },
    ];

    const base = buildPlan("webtoon_standard", sheet);
    const rhythm = { version: 1 as const, beats, budget: 30 };
    const plan = suggestRhythm(base, beats, rhythm.budget);

    expect(totalPanels(plan)).toBe(30);
    expect(plan.pages.filter((p) => p.panelCount === 1)).toHaveLength(3);
    expect(plan.pages.filter((p) => p.panelCount === 2)).toHaveLength(9);
    expect(plan.pages.filter((p) => p.panelCount === 3)).toHaveLength(3);
    expect(plan.pages.every((p) => !p.locked)).toBe(true);

    const approved = { ...sheet, rhythm };
    expect(planFits("webtoon_standard", approved, plan)).toBe(true);
    expect(planFits("webtoon_standard", sheet, plan)).toBe(false);

    // Author lock must be preserved even under tighter budget
    const lockedBase = changeCount(base, 0, 3);
    const tight = suggestRhythm(lockedBase, beats, 22);
    expect(tight.pages[0].locked).toBe(true);
    expect(tight.pages[0].panelCount).toBe(3);
    expect(totalPanels(tight)).toBeLessThanOrEqual(22);
  });
});
