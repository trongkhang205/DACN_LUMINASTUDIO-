import { describe, it, expect } from "vitest";
import { scoreFrames, buildG06StudioDeck } from "../../scripts/qa/v43-studio.mjs";

describe("V43 G06 — Studio scoreFrames(ratings, attempts) & 50-scene deck", () => {
  it("builds exact 50 stratified scenes (40 dev / 10 holdout = 20%) and 6 hard probes with seeds 4301..4303", () => {
    const { hardProbes, scenes } = buildG06StudioDeck();
    expect(hardProbes).toHaveLength(6);
    expect(scenes).toHaveLength(50);
    expect(scenes.filter((s) => s.split === "holdout")).toHaveLength(10);
    expect(scenes.filter((s) => s.split === "dev")).toHaveLength(40);
    expect(hardProbes[1].offscreenIds).toEqual(["v43-char-minh"]);
  });

  it("scores observable identity separately from occluded/missing characters and counts rejected attempt ms in msPerAccepted", () => {
    const ratings = [
      {
        id: "f1",
        countCorrect: true,
        actionCorrect: true,
        accepted: true,
        attemptsUsed: 1,
        characters: [
          { id: "an", observable: true, identityCorrect: true, wardrobeCorrect: true },
          { id: "minh", observable: false, occluded: true, identityCorrect: false, wardrobeCorrect: false },
        ],
      },
      {
        id: "f2",
        countCorrect: true,
        actionCorrect: false,
        accepted: true,
        attemptsUsed: 2,
        characters: [
          { id: "an", observable: true, identityCorrect: false, wardrobeCorrect: true }, // eye drift amber->blue!
        ],
      },
      {
        id: "f3",
        countCorrect: false,
        actionCorrect: false,
        accepted: false,
        attemptsUsed: 2,
        characters: [],
      },
    ];
    const attempts = [
      { id: "f1", attempt: 1, elapsedMs: 10000 },
      { id: "f2", attempt: 1, elapsedMs: 11000 },
      { id: "f2", attempt: 2, elapsedMs: 11000 },
      { id: "f3", attempt: 1, elapsedMs: 9000 },
      { id: "f3", attempt: 2, elapsedMs: 9000 },
    ];
    const res = scoreFrames(ratings, attempts);
    expect(res.observableCharacterTurns).toBe(2);
    expect(res.missingOrOccludedTurns).toBe(1);
    expect(res.identity).toBe(0.5);
    expect(res.wardrobe).toBe(1);
    expect(res.count).toBeCloseTo(2 / 3, 5);
    expect(res.action).toBeCloseTo(1 / 3, 5);
    expect(res.accepted).toBe(2);
    expect(res.firstPass).toBeCloseTo(1 / 3, 5);
    // Total 50000ms across 5 attempts / 2 accepted frames = 25000ms per accepted frame!
    expect(res.msPerAccepted).toBe(25000);
    expect(res.status).toBe("OK");
  });

  it("marks UNACCEPTABLE with msPerAccepted=null when 0 frames are accepted", () => {
    const res = scoreFrames(
      [{ id: "f1", countCorrect: false, actionCorrect: false, accepted: false, attemptsUsed: 2, characters: [] }],
      [{ id: "f1", attempt: 1, elapsedMs: 12000 }]
    );
    expect(res.accepted).toBe(0);
    expect(res.msPerAccepted).toBeNull();
    expect(res.status).toBe("UNACCEPTABLE");
  });
});
