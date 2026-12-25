import { describe, it, expect } from "vitest";
import { buildFramePlan } from "@/lib/studio/frame-plan";
import { stateAt, type CharacterTimelineLedger } from "@/lib/studio/character-state";
import { SDXL_MIN_ALIGNED_PIXELS } from "@/lib/studio/panel-quality";

const ledger: CharacterTimelineLedger = {
  timelineVersion: 1,
  characters: {
    "v43-char-an": {
      id: "v43-char-an",
      canonicalName: "An",
      fixedTraitsEn: "amber eyes, short brown hair",
      appearanceVersion: 1,
      defaultOutfitId: "yellow_raincoat",
      referenceIds: ["ref-an-v1"],
    },
    "v43-char-minh": {
      id: "v43-char-minh",
      canonicalName: "Minh",
      fixedTraitsEn: "blue eyes, short black hair",
      appearanceVersion: 1,
      defaultOutfitId: "blue_jacket",
      referenceIds: ["ref-minh-v1"],
    },
  },
  events: [
    {
      id: "ev-ch1",
      chapterNumber: 1,
      narrativeOrder: 1,
      storyTime: 100,
      mutations: [{ kind: "acquire_prop", characterId: "v43-char-an", propId: "brass_ticket", unique: true }],
    },
    {
      id: "ev-ch2",
      chapterNumber: 2,
      narrativeOrder: 2,
      storyTime: 200,
      mutations: [
        { kind: "transfer_prop", fromCharacterId: "v43-char-an", toCharacterId: "v43-char-minh", propId: "brass_ticket", unique: true },
        { kind: "add_injury", characterId: "v43-char-an", injury: "left_wrist_bandage" },
      ],
    },
  ],
};

describe("V43 G15 — buildFramePlan (offscreen radio, no-human clock, contact embrace, token budget, 520k floor)", () => {
  it("excludes offscreen radio speaker Minh from visibleIds & referenceIds while keeping An's brass_ticket state", () => {
    const stateMap = {
      "v43-char-an": stateAt("v43-char-an", "ev-ch1", 1, ledger),
      "v43-char-minh": stateAt("v43-char-minh", "ev-ch1", 1, ledger),
    };
    const plan = buildFramePlan(
      {
        id: "f-radio",
        sourceIds: ["ch1-s2"],
        eventId: "ev-ch1",
        locationId: "v43-loc-platform",
        locationEn: "rainy train platform 4 at night",
        camera: "medium shot",
        action: "listening to old radio static",
        sceneKind: "character",
        visibleIds: ["v43-char-an", "v43-char-minh"],
        offscreenIds: ["v43-char-minh"], // Minh speaks ONLY over radio!
        dialogueIds: ["dlg-minh-radio-1"],
        revision: 1,
      },
      stateMap
    );

    expect(plan.visibleIds).toEqual(["v43-char-an"]);
    expect(plan.offscreenIds).toEqual(["v43-char-minh"]);
    expect(plan.referenceIds).toEqual(["ref-an-v1"]);
    expect(plan.promptEn).toContain("amber eyes");
    expect(plan.promptEn).toContain("brass ticket");
    expect(plan.alignedPixels).toBeGreaterThanOrEqual(SDXL_MIN_ALIGNED_PIXELS);
    expect(plan.estimatedClipTokens).toBeLessThanOrEqual(77);
  });

  it("forces ipAdapterScale=0, empty refs, and no-humans on object/scenery clock scene", () => {
    const plan = buildFramePlan(
      {
        id: "f-clock",
        sourceIds: ["ch1-s3"],
        eventId: "ev-ch1",
        locationId: "v43-loc-platform",
        locationEn: "old station clock showing 00:17 in rain",
        camera: "close-up",
        action: "raindrops sliding down roman numerals",
        sceneKind: "object",
        visibleIds: [],
        offscreenIds: ["v43-char-minh"],
        revision: 1,
      },
      {}
    );
    expect(plan.referenceIds).toEqual([]);
    expect(plan.ipAdapterScale).toBe(0);
    expect(plan.promptEn.toLowerCase()).toContain("no humans");
    expect(plan.enableFaceDetailer).toBe(false);
    expect(plan.alignedPixels).toBeGreaterThanOrEqual(SDXL_MIN_ALIGNED_PIXELS);
  });

  it("keeps both subjects together on embrace scene (allowRegionalSplit=false, no solo, <= 77 CLIP tokens)", () => {
    const stateMap = {
      "v43-char-an": stateAt("v43-char-an", "ev-ch2", 1, ledger),
      "v43-char-minh": stateAt("v43-char-minh", "ev-ch2", 1, ledger),
    };
    const plan = buildFramePlan(
      {
        id: "f-embrace",
        sourceIds: ["ch2-s4"],
        eventId: "ev-ch2",
        locationId: "v43-loc-platform",
        locationEn: "rainy train station platform",
        camera: "medium close-up",
        action: "warm protective embrace in pouring rain",
        sceneKind: "interaction",
        visibleIds: ["v43-char-an", "v43-char-minh"],
        isContactInteraction: true,
        revision: 2,
      },
      stateMap
    );
    expect(plan.referenceIds).toEqual(["ref-an-v1", "ref-minh-v1"]);
    expect(plan.allowRegionalSplit).toBe(false);
    expect(plan.promptEn.toLowerCase()).not.toContain("solo");
    expect(plan.promptEn).toContain("left wrist bandage");
    expect(plan.enableFaceDetailer).toBe(true);
    expect(plan.estimatedClipTokens).toBeLessThanOrEqual(77);
  });
});
