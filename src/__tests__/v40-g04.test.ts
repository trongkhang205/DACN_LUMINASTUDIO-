import { describe, expect, it } from "vitest";
import fixture from "./fixtures/v40-story.json";
import {fitsPageBudget,pageSource,reviewLedger,reviewedSource,castVersion,type StoryReview} from "@/lib/studio/story-review";
import {
  buildContinuitySnapshot,
  buildStoryCoverageLedger,
  computeSourceVersion,
  detectSourceEditImpact,
  evaluateStoryFidelity,
  extractSourceBeats,
  planLengthAllocation,
  repairInvalidItemsBounded,
  validateScriptAgainstContinuity,
} from "@/lib/studio/story-coverage";

const fullSourceText = fixture.numberedBeats.map((b) => b.text).join("\n\n");

it("keeps approved omissions out of prompts and unfinished beats pending during resume",()=>{
  const review:StoryReview={source:"1. Bến ga\n2. Dữ kiện bỏ\n3. Chuyến tàu",mode:"fixed",omitted:["beat-02"],
    hasSource:true,locks:"",hooks:"",expand:false,revision:"a".repeat(64),castVersion:castVersion([])};
  expect(reviewedSource(review.source,review)).toBe("1. Bến ga\n3. Chuyến tàu");
  expect(reviewedSource(review.source,{...review,omitted:["beat-99"]})).toBe("");
  expect(fitsPageBudget({...review,omitted:[]},"a".repeat(4501),15)).toBe(false);
  expect(fitsPageBudget({...review,omitted:[]},"a".repeat(4500),15)).toBe(true);
  expect(pageSource(review,4,2)).toBe("1. Bến ga");
  expect(pageSource(review,4,3)).toBe("3. Chuyến tàu");
  expect(reviewLedger(review,4,["p1"]).coveredCount).toBe(0);
  expect(reviewLedger(review,4,["p1","p2","p3"]).remainingBeatIds).toEqual(["beat-03"]);
  expect(reviewLedger(review,4,["p1","p2","p3","p4"]).entries[2].pageIds).toEqual(["p3","p4"]);
});

it("invalidates character edits but tolerates SQL row order",()=>{
  const cast=fixture.characters.map(c=>({id:c.id,updatedAt:new Date(0)}));
  const version=castVersion(cast);
  expect(castVersion(cast.reverse())).toBe(version);
  cast[0].updatedAt=new Date(1);
  expect(castVersion(cast)).not.toBe(version);
});

it("preserves short sources, CRLF offsets, introductory and unnumbered paragraphs", () => {
  const sourceText = "  Đêm.\r\n1. An\r\n\r\nCầu gãy.\r\n2. Minh";
  const ledger = buildStoryCoverageLedger({ sourceText, totalPages: 2, lengthMode: "fixed" });
  expect(ledger.entries.map(({sourceRange:r}) => sourceText.slice(r!.start,r!.end).trim()))
    .toEqual(["Đêm.", "1. An", "Cầu gãy.", "2. Minh"]);
  expect(detectSourceEditImpact(sourceText,sourceText.trim(),ledger).stale).toBe(true);
});

it("rejects malformed JSON items, ambiguous names and foreign IDs even when the name matches", () => {
  const continuity = buildContinuitySnapshot({projectId:fixture.projectId,targetChapterNumber:1,upToPageCount:0,roster:fixture.characters});
  const base = {prompt:"An waves",dialogue:"Chào!",speaker:"An"};
  const check = validateScriptAgainstContinuity({expectedPanelCount:5, continuity,
    sceneCastIds:fixture.characters.slice(0,2).map(c=>c.id),
    panels:JSON.parse(JSON.stringify([null,base,{...base,speakerId:fixture.characters[2].id},
      {...base,castIds:[fixture.characters[2].id]}, {...base,speakerId:fixture.characters[0].id}]))});
  expect(check.invalidItemIndices).toEqual([0,1,2,3]);
});

describe("V40 G04 — Story coverage ledger, character memory, and AI fidelity guards", () => {
  it("parses 25 numbered beats with exact sourceRange, tracks many-to-many page mappings, and flags mid-story edits without assuming 1 beat = 1 page", () => {
    const beats = extractSourceBeats(fullSourceText);
    expect(beats).toHaveLength(25);
    expect(beats[0].beatId).toBe("beat-01");
    expect(beats[24].beatId).toBe("beat-25");
    for (const b of beats) {
      expect(b.sourceRange).not.toBeNull();
      expect(fullSourceText.slice(b.sourceRange!.start, b.sourceRange!.end)).toContain(b.excerptVi.slice(0, 24));
    }

    // Map 25 beats across 10 pages (many-to-many: some pages cover 3 beats, climax beat-24 spans 2 pages)
    const ledger = buildStoryCoverageLedger({
      sourceText: fullSourceText,
      lengthMode: "fixed",
      totalPages: 10,
      omittedBeatIds: ["beat-08", "beat-13"],
      committedPages: [
        { pageId: "p1", pageIndex: 1, beatIds: ["beat-01", "beat-02", "beat-03"] },
        { pageId: "p2", pageIndex: 2, beatIds: ["beat-04", "beat-05"] },
        { pageId: "p9", pageIndex: 9, beatIds: ["beat-24"] },
        { pageId: "p10", pageIndex: 10, beatIds: ["beat-24", "beat-25"] },
      ],
    });

    expect(ledger.sourceVersion).toBe(computeSourceVersion(fullSourceText));
    expect(ledger.entries).toHaveLength(25);
    const b1 = ledger.entries.find((e) => e.beatId === "beat-01")!;
    const b8 = ledger.entries.find((e) => e.beatId === "beat-08")!;
    const b10 = ledger.entries.find((e) => e.beatId === "beat-10")!;
    const b24 = ledger.entries.find((e) => e.beatId === "beat-24")!;

    expect(b1.status).toBe("covered");
    expect(b1.pageIds).toEqual(["p1"]);
    expect(b8.status).toBe("omitted_by_author");
    expect(b10.status).toBe("pending");
    expect(b24.status).toBe("covered");
    expect(b24.pageIds).toEqual(["p9", "p10"]);

    // Edit beat-03 in the beginning after AI already generated the outline -> marks stale & pinpoints affected beats
    const editedSource = fullSourceText.replace("chưa ngắt nguồn", "đã bị sét đánh chập mạch cao thế");
    const impact = detectSourceEditImpact(fullSourceText, editedSource, ledger);
    expect(impact.stale).toBe(true);
    expect(impact.affectedBeatIds).toContain("beat-03");
    expect(impact.requiresReapproval).toBe(true);
  });

  it("handles fixed, flexible, and open length modes without auto-running extra GPU or forcing an ending", () => {
    const beats = extractSourceBeats(fullSourceText);

    // Fixed 8 pages for 25 beats -> requires explicit author review of condensation/omission candidates
    const fixed = planLengthAllocation({
      beats,
      targetPages: 8,
      mode: "fixed",
      hasSourceText: true,
    });
    expect(fixed.mode).toBe("fixed");
    expect(fixed.omissionCandidates.length).toBeGreaterThan(0);
    expect(fixed.autoRunExtraGpu).toBe(false);

    // Flexible -> recommends realistic page range and natural scene break points
    const flexible = planLengthAllocation({
      beats,
      targetPages: 15,
      mode: "flexible",
      hasSourceText: true,
    });
    expect(flexible.recommendedRange.maxPages).toBeGreaterThanOrEqual(20);
    expect(flexible.suggestedBreakPoints.length).toBeGreaterThan(0);

    // Open prompt with no source text -> preserves unresolved hooks and asks author before expanding
    const open = planLengthAllocation({
      beats: [],
      targetPages: 15,
      mode: "open",
      hasSourceText: false,
      openHooksVi: fixture.openPromptCase.unresolvedHooksVi,
    });
    expect(open.unresolvedHooksVi).toEqual(fixture.openPromptCase.unresolvedHooksVi);
    expect(open.needsAuthorExpansionPrompt).toBe(true);
    expect(open.forceStoryEnding).toBe(false);
    expect(open.autoRunExtraGpu).toBe(false);
  });

  it("builds editable continuity summary prioritized by author_locked > approved_page, isolating homonymous IDs, lost props, future chapters, and foreign projects", () => {
    const snapshot = buildContinuitySnapshot({
      projectId: fixture.projectId,
      targetChapterNumber: 2,
      upToPageCount: 15,
      roster: fixture.characters,
      approvedChapters: [
        {
          projectId: fixture.projectId,
          chapterNumber: 1,
          summaryVi: "An Thợ Đồng Hồ bị rách tay trái, đánh rơi đèn bão đồng xuống vực sông Hồng ở trang 14.",
          locationVi: "Hành lang sắt tháp Bắc ga Lâm Giang",
          timestampVi: "0 giờ 17 phút",
          lastDialogueVi: {
            speakerId: fixture.characters[1].id,
            speakerName: "An",
            text: "Cháu tuyệt đối không kéo cần gạt đỏ!",
          },
          characterEvents: [
            {
              characterId: fixture.characters[0].id,
              injuryAddedVi: "rách mu bàn tay trái, quấn khăn vải đỏ",
              propLostVi: "đèn bão đồng",
            },
          ],
        },
        // Future chapter 3 MUST NOT leak when editing/appending chapter 2 or 1.5!
        {
          projectId: fixture.projectId,
          chapterNumber: 3,
          summaryVi: fixture.futureChapterFact.forbiddenLeakVi,
          locationVi: "Lòng sông sau khi cầu sập",
          timestampVi: "05 giờ 30 sáng",
          characterEvents: [
            {
              characterId: fixture.characters[0].id,
              propLostVi: "tuốc nơ vít bạc",
            },
          ],
        },
        // Foreign project chapter MUST NOT leak!
        {
          projectId: fixture.foreignProjectCharacter.projectId,
          chapterNumber: 1,
          summaryVi: "Kael vung thanh kiếm sét đen",
          locationVi: "Thành phố ngầm",
          timestampVi: "12 giờ trưa",
          characterEvents: [
            {
              characterId: fixture.foreignProjectCharacter.id,
              injuryAddedVi: "gãy vai phải",
            },
          ],
        },
      ],
      authorLocks: {
        timestampVi: "0 giờ 17 phút (đang đếm ngược)",
        characterOverrides: {
          [fixture.characters[0].id]: {
            outfitVi: "Áo mưa vàng sẫm đã rách tay áo trái",
          },
        },
      },
    });

    expect(snapshot.timestampVi).toBe("0 giờ 17 phút (đang đếm ngược)");
    expect(snapshot.locationVi).toBe("Hành lang sắt tháp Bắc ga Lâm Giang");
    expect(JSON.stringify(snapshot)).not.toContain("05 giờ 30");
    expect(JSON.stringify(snapshot)).not.toContain("Kael");

    const watchmakerAn = snapshot.characters.find((c) => c.characterId === fixture.characters[0].id)!;
    const stationmasterAn = snapshot.characters.find((c) => c.characterId === fixture.characters[1].id)!;
    expect(watchmakerAn.name).toBe("An");
    expect(stationmasterAn.name).toBe("An");
    expect(watchmakerAn.outfitVi).toBe("Áo mưa vàng sẫm đã rách tay áo trái");
    expect(watchmakerAn.source).toBe("author_locked");
    expect(watchmakerAn.injuriesVi).toContain("rách mu bàn tay trái, quấn khăn vải đỏ");
    expect(watchmakerAn.lostPropsVi).toContain("đèn bão đồng");
    expect(watchmakerAn.heldPropsVi).not.toContain("đèn bão đồng");
    expect(watchmakerAn.heldPropsVi).toContain("vé đồng cũ");
    // Future chapter 3 lost prop MUST NOT apply at chapter 2!
    expect(watchmakerAn.heldPropsVi).toContain("tuốc nơ vít bạc");
    // Homonymous Ông An Trưởng Ga was NOT injured and did NOT lose props!
    expect(stationmasterAn.injuriesVi).toHaveLength(0);
  });

  it("validates generated scripts, repairs only failing items once, and scores 6 axes (0/1/2) while separating AI errors from image mapping errors", async () => {
    const snapshot = buildContinuitySnapshot({
      projectId: fixture.projectId,
      targetChapterNumber: 2,
      upToPageCount: 15,
      roster: fixture.characters,
      approvedChapters: [
        {
          projectId: fixture.projectId,
          chapterNumber: 1,
          summaryVi: "Đèn bão đồng đã rơi mất xuống vực.",
          locationVi: "Tháp Bắc",
          timestampVi: "0 giờ 17 phút",
          characterEvents: [
            {
              characterId: fixture.characters[0].id,
              injuryAddedVi: "rách mu bàn tay trái, quấn khăn vải đỏ",
              propLostVi: "đèn bão đồng",
            },
          ],
        },
      ],
    });

    const badPanels = [
      {
        index: 0,
        prompt: "Watchmaker An holding brass storm lantern at signal console",
        dialogue: "Chị không kéo cần gạt đỏ!",
        speaker: "An",
        castIds: [fixture.characters[0].id],
        action: "gài chốt khóa bạc",
      },
      {
        index: 1,
        prompt: "Minh holding blue flare in last train car",
        dialogue: "Em còn 2 quả pháo sáng xanh!",
        speaker: "Kẻ Lạ Ngoài Cảnh",
        castIds: [fixture.characters[2].id],
        action: "bắn pháo sáng",
      },
    ];

    const check0 = validateScriptAgainstContinuity({
      expectedPanelCount: 2,
      sceneCastIds: [fixture.characters[0].id, fixture.characters[2].id],
      continuity: snapshot,
      mustFacts: ["không kéo cần gạt đỏ", "2 quả pháo sáng xanh"],
      panels: badPanels,
    });
    expect(check0.valid).toBe(false);
    expect(check0.invalidItemIndices).toEqual([0, 1]);

    // Bounded repair: regenerates ONLY failing items at most once, leaves author review flag if an item still fails
    let repairCalls = 0;
    const repaired = await repairInvalidItemsBounded({
      items: badPanels,
      invalidIndices: check0.invalidItemIndices,
      maxRetries: 1,
      regenerateItem: async (idx) => {
        repairCalls++;
        if (idx === 0) {
          // Fixed lost lantern prop!
          return {
            ...badPanels[0],
            prompt: "Watchmaker An with red bandage on left hand locking silver safety pin in dark tower",
          };
        }
        // Still wrong speaker on item 1 -> must stop after 1 retry and flag for author review!
        return badPanels[1];
      },
      validateItem: (item) =>
        validateScriptAgainstContinuity({
          expectedPanelCount: 1,
          sceneCastIds: [fixture.characters[0].id, fixture.characters[2].id],
          continuity: snapshot,
          mustFacts: [],
          panels: [item],
        }).valid,
    });

    expect(repairCalls).toBe(2);
    expect(repaired.stillInvalidIndices).toEqual([1]);
    expect(repaired.needsAuthorReview).toBe(true);

    // 6-axis 0/1/2 scoring + separation of AI generation error vs image mapping error
    const aiFaultEval = evaluateStoryFidelity({
      continuity: snapshot,
      expectedNegations: ["không kéo cần gạt đỏ"],
      expectedQuantities: ["2 quả pháo sáng xanh"],
      expectedTime: "0 giờ 17",
      sceneCastIds: [fixture.characters[0].id, fixture.characters[2].id],
      scriptPanels: [
        {
          prompt: "An pulls the red lever while holding the lost brass storm lantern, đèn bão đồng",
          dialogue: "Chị kéo cần gạt đỏ đây!",
          speakerId: fixture.characters[0].id,
          castIds: [fixture.characters[0].id],
        },
      ],
      mappedImageRequests: [
        {
          mappedCharacterIds: [fixture.characters[0].id],
          referenceImageUrls: ["/uploads/an-watchmaker.png"],
        },
      ],
    });
    expect(aiFaultEval.scores.meaning).toBe(0); // Inverted negation!
    expect(aiFaultEval.scores.props).toBe(0); // Resurrected lost prop!
    expect(aiFaultEval.faultLayer).toBe("ai_generation");
    expect(aiFaultEval.needsReview).toBe(true);

    const mappingFaultEval = evaluateStoryFidelity({
      continuity: snapshot,
      expectedNegations: ["không kéo cần gạt đỏ"],
      expectedQuantities: ["2 quả pháo sáng xanh"],
      expectedTime: "0 giờ 17",
      sceneCastIds: [fixture.characters[0].id, fixture.characters[1].id],
      scriptPanels: [
        {
          prompt: "Watchmaker An with red bandage on left hand at 0 giờ 17, không kéo cần gạt đỏ, 2 quả pháo sáng xanh",
          dialogue: "Cháu không kéo cần gạt đỏ lúc 0 giờ 17, còn 2 quả pháo sáng xanh.",
          speakerId: fixture.characters[0].id,
          castIds: [fixture.characters[0].id],
          actionVi: "gài chốt khóa bạc",
        },
      ],
      // Script chose Watchmaker An (2201), but image mapper attached Stationmaster An's reference (2202)!
      mappedImageRequests: [
        {
          mappedCharacterIds: [fixture.characters[1].id],
          referenceImageUrls: ["/uploads/stationmaster-an.png"],
        },
      ],
    });
    expect(mappingFaultEval.scores.meaning).toBe(2);
    expect(mappingFaultEval.scores.props).toBe(2);
    expect(mappingFaultEval.faultLayer).toBe("image_mapping");
    expect(mappingFaultEval.needsReview).toBe(true);
  });
});
