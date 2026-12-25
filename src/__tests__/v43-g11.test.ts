import { describe, it, expect } from "vitest";
import { buildContext } from "@/lib/story-context";

describe("V43 G11 — Story-scoped translation memory buildContext", () => {
  it("isolates identical character names across two stories and blocks future-chapter spoilers", () => {
    const ctx = buildContext("story-A", "ch-4", ["s1", "s2"], "en->vi", {
      currentChapterNumber: 4,
      revision: { contentRevision: 1, glossaryRevision: 3, editRevision: 1 },
      glossary: [
        { storyId: "story-A", sourceTerm: "Minh", targetTerm: "Minh (Sân Ga)", approved: true },
        { storyId: "story-A", sourceTerm: "Minh", targetTerm: "Minh máy gợi ý", approved: false },
        { storyId: "story-B", sourceTerm: "Minh", targetTerm: "Minh (Tiên Hiệp)", approved: true },
      ],
      relationships: [
        { storyId: "story-A", fromCharacterId: "minh", toCharacterId: "an", pronounRule: "tôi/cô", effectiveFromChapter: 1 },
        { storyId: "story-A", fromCharacterId: "minh", toCharacterId: "an", pronounRule: "em/chị", effectiveFromChapter: 5 }, // future spoiler!
      ],
      chapterSummaries: [
        { storyId: "story-A", chapterId: "ch-1", chapterNumber: 1, summary: "An giữ vé đồng." },
        { storyId: "story-A", chapterId: "ch-5", chapterNumber: 5, summary: "Tiết lộ bí mật chương 5 (tương lai)." },
        { storyId: "story-B", chapterId: "ch-b1", chapterNumber: 1, summary: "Truyện khác không liên quan." },
      ],
    });

    // Approved term from story-A wins over machine suggestion & story-B
    expect(ctx.terms).toHaveLength(1);
    expect(ctx.terms[0].targetTerm).toBe("Minh (Sân Ga)");
    expect(ctx.terms[0].source).toBe("story_approved");

    // At chapter 4, relationship MUST still be ch.1 ("tôi/cô"), NOT ch.5 ("em/chị")
    expect(ctx.relationships).toHaveLength(1);
    expect(ctx.relationships[0].pronounRule).toBe("tôi/cô");

    // Summary includes ch.1 and excludes ch.5 + story-B
    expect(ctx.priorSummary).toContain("An giữ vé đồng.");
    expect(ctx.priorSummary).not.toContain("chương 5");
    expect(ctx.priorSummary).not.toContain("Truyện khác");
  });

  it("applies chapter-5 relationship shift at chapter 5, reverts during flashback to chapter 2, and isolates personal memory per account", () => {
    const sharedSources = {
      revision: { contentRevision: 1, glossaryRevision: 4, editRevision: 1 },
      relationships: [
        { storyId: "story-A", fromCharacterId: "minh", toCharacterId: "an", pronounRule: "tôi/cô", effectiveFromChapter: 1 },
        { storyId: "story-A", fromCharacterId: "minh", toCharacterId: "an", pronounRule: "em/chị", effectiveFromChapter: 5 },
      ],
      personalMemory: {
        enabled: true,
        requesterUserId: "user-1",
        entries: [
          { ownerUserId: "user-1", sourceTerm: "Signal Box", targetTerm: "Hộp tín hiệu cá nhân" },
          { ownerUserId: "user-2", sourceTerm: "Secret Term", targetTerm: "Rò rỉ tài khoản 2" },
        ],
      },
    };

    const ch5 = buildContext("story-A", "ch-5", ["s1"], "en->vi", {
      ...sharedSources,
      currentChapterNumber: 5,
    });
    expect(ch5.relationships[0].pronounRule).toBe("em/chị");
    // Personal memory includes user-1 ONLY, zero cross-account leak from user-2
    expect(ch5.terms.map((t) => t.sourceTerm)).toEqual(["Signal Box"]);

    // Flashback to chapter 2 inside chapter 5 uses chapter-2 relationship ("tôi/cô")
    const ch5Flashback = buildContext("story-A", "ch-5", ["s2"], "en->vi", {
      ...sharedSources,
      currentChapterNumber: 5,
      isFlashbackScene: true,
      flashbackTimeChapter: 2,
      personalMemory: { ...sharedSources.personalMemory, enabled: false },
    });
    expect(ch5Flashback.relationships[0].pronounRule).toBe("tôi/cô");
    // Personal memory disabled -> 0 personal terms applied
    expect(ch5Flashback.terms).toEqual([]);
  });
});
