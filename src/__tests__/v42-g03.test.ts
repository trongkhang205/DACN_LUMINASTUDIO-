import { describe, it, expect } from "vitest";
import { planShot } from "@/lib/studio/panel-direction";
import { getV42FlagsForProject, isV42ProtectedDemo } from "@/lib/studio/v42-flags";

describe("V42 G03 — Đạo diễn khung, chủ thể & giữ nhân vật", () => {
  it("offscreenSpeakerIsNotVisible removes all character refs on object/vehicle frames even when speaker is Minh", () => {
    const clock = planShot({
      sceneType: "object_scenery",
      visibleCharacterIds: [],
      speakerCharacterId: "minh",
      basePromptEn: "1girl vintage railway clock tower frozen at 00:17",
    });
    expect(clock.referenceCharacterIds).toEqual([]);
    expect(clock.ipAdapterScale).toBe(0);
    expect(clock.directedPromptEn).toContain("no humans");
    expect(clock.directedPromptEn).not.toMatch(/\b1girl\b/i);
    expect(clock.warnings).toContain("offscreen_speaker_excluded_from_visual_refs");
  });

  it("hugHasTwoSubjectsWithoutSeparation keeps both subjects and disables regional left/right split", () => {
    const hug = planShot({
      sceneType: "two_person_contact",
      visibleCharacterIds: ["an", "minh"],
      interaction: "hug",
      basePromptEn: "solo, standing far apart, young woman in yellow coat hugging younger brother in blue jacket",
    });
    expect(hug.referenceCharacterIds).toEqual(["an", "minh"]);
    expect(hug.allowRegionalSplit).toBe(false);
    expect(hug.directedPromptEn).toContain("2people");
    expect(hug.directedPromptEn).not.toMatch(/\bsolo\b/i);
    expect(hug.requiresAuthorReview).toBe(false);
  });

  it("continuitySurvivesResume carries injuries, props and time tags cleanly and protects all 3 demo IDs", () => {
    const shot = planShot({
      sceneType: "character_action_prop",
      visibleCharacterIds: ["an"],
      interaction: "inserting_prop",
      basePromptEn: "1girl watchmaker inserting brass ticket into relay",
      continuity: {
        pageNumber: 22,
        injuries: ["red_bandage_left_wrist"],
        props: ["brass_ticket_intact"],
        timeLabel: "00:17",
      },
    });
    expect(shot.continuityTags).toEqual(["red_bandage_left_wrist", "brass_ticket_intact", "time:00:17"]);
    expect(isV42ProtectedDemo("348ce9d3-e705-4555-ae68-16de7b09b625")).toBe(true);
    expect(isV42ProtectedDemo("77913623-5454-4f11-a7e6-a581d3ba68a6")).toBe(true);
    expect(isV42ProtectedDemo("817374c0-1f13-4e81-a0aa-8a0b5030c7c0")).toBe(true);
    expect(getV42FlagsForProject("817374c0-1f13-4e81-a0aa-8a0b5030c7c0").direction).toBe(false);
  });
});
