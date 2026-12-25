import { describe, it, expect } from "vitest";
import {
  stateAt,
  assertUniquePropIntegrity,
  listAffectedFramesOnAppearanceChange,
  type CharacterTimelineLedger,
} from "@/lib/studio/character-state";

function makeV43ThreeChapterLedger(): CharacterTimelineLedger {
  return {
    timelineVersion: 1,
    characters: {
      "v43-char-an": {
        id: "v43-char-an",
        canonicalName: "An",
        aliases: ["Chị An"],
        fixedTraitsEn: "amber eyes, short brown hair",
        appearanceVersion: 1,
        defaultOutfitId: "yellow_raincoat",
        referenceIds: ["ref-an-front-v1"],
        approvedBy: "author-1",
      },
      "v43-char-minh": {
        id: "v43-char-minh",
        canonicalName: "Minh",
        aliases: ["Cậu Minh"],
        fixedTraitsEn: "blue eyes, short black hair",
        appearanceVersion: 1,
        defaultOutfitId: "blue_jacket",
        referenceIds: ["ref-minh-front-v1"],
        approvedBy: "author-1",
      },
    },
    events: [
      {
        id: "ev-ch1-ticket",
        chapterNumber: 1,
        narrativeOrder: 1,
        storyTime: 100,
        sourceExcerpt: "An nắm chặt chiếc vé đồng dưới mưa ở sân ga số 4.",
        mutations: [{ kind: "acquire_prop", characterId: "v43-char-an", propId: "brass_ticket", unique: true }],
      },
      {
        id: "ev-ch2-handover-injury",
        chapterNumber: 2,
        narrativeOrder: 2,
        storyTime: 200,
        sourceExcerpt: "An trao chiếc vé đồng cho Minh; cổ tay trái của An bị mảnh sắt cứa rách.",
        mutations: [
          { kind: "transfer_prop", fromCharacterId: "v43-char-an", toCharacterId: "v43-char-minh", propId: "brass_ticket", unique: true },
          { kind: "add_injury", characterId: "v43-char-an", injury: "left_wrist_bandage" },
        ],
      },
      {
        id: "ev-ch3-present",
        chapterNumber: 3,
        narrativeOrder: 3,
        storyTime: 300,
        sourceExcerpt: "Minh giữ chiếc vé đồng trong tay, cổ tay trái An vẫn quấn băng.",
        mutations: [],
      },
      {
        id: "ev-ch3-flashback-before-injury",
        chapterNumber: 3,
        narrativeOrder: 4, // appears LATER in narrative (Ch.3)
        storyTime: 50,     // occurred EARLIER chronologically (before Ch.1/Ch.2!)
        isFlashback: true,
        sourceExcerpt: "Hồi tưởng mùa hè trước cơn bão — cổ tay An hoàn toàn lành lặn.",
        mutations: [],
      },
    ],
  };
}

describe("V43 G14 — Character Timeline State & Unique Prop Integrity", () => {
  it("tracks 3-chapter canonical V43 scenario: Ch.3 Minh holds brass_ticket, An has left_wrist_bandage, flashback has NO injury", () => {
    const ledger = makeV43ThreeChapterLedger();

    const ch1An = stateAt("v43-char-an", "ev-ch1-ticket", 1, ledger);
    expect(ch1An.propIds).toEqual(["brass_ticket"]);
    expect(ch1An.injuries).toEqual([]);

    const ch3Minh = stateAt("v43-char-minh", "ev-ch3-present", 1, ledger);
    expect(ch3Minh.propIds).toEqual(["brass_ticket"]);

    const ch3An = stateAt("v43-char-an", "ev-ch3-present", 1, ledger);
    expect(ch3An.propIds).toEqual([]);
    expect(ch3An.injuries).toEqual(["left_wrist_bandage"]);

    // Flashback narrated in Chapter 3 (narrativeOrder=4) at storyTime=50 MUST NOT have injury or future ticket transfer!
    const flashbackAn = stateAt("v43-char-an", "ev-ch3-flashback-before-injury", 1, ledger);
    expect(flashbackAn.injuries).toEqual([]);
    expect(flashbackAn.propIds).toEqual([]);
  });

  it("rejects simultaneous dual ownership of unique prop brass_ticket", () => {
    const badLedger = makeV43ThreeChapterLedger();
    badLedger.events.push({
      id: "ev-bad-dup",
      chapterNumber: 1,
      narrativeOrder: 1.5,
      storyTime: 150,
      mutations: [{ kind: "acquire_prop", characterId: "v43-char-minh", propId: "brass_ticket", unique: true }],
    });
    expect(() => assertUniquePropIntegrity(badLedger)).toThrow(/cannot be owned simultaneously/i);
  });

  it("lists only draft frames affected by appearance version update while preserving approved frames", () => {
    const res = listAffectedFramesOnAppearanceChange("v43-char-an", 2, [
      { id: "p1-f1", visibleCharacterIds: ["v43-char-an"], appearanceVersions: { "v43-char-an": 1 }, approved: true },
      { id: "p2-f1", visibleCharacterIds: ["v43-char-an"], appearanceVersions: { "v43-char-an": 1 }, approved: false },
      { id: "p2-f2", visibleCharacterIds: ["v43-char-minh"], appearanceVersions: { "v43-char-minh": 1 }, approved: false },
    ]);
    expect(res.preservedApprovedFrameIds).toEqual(["p1-f1"]);
    expect(res.affectedDraftFrameIds).toEqual(["p2-f1"]);
  });
});
