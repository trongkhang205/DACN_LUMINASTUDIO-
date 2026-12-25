import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockGetServerSession, mockPrisma, mockGenerateStudioImage, mockComposePage } = vi.hoisted(() => ({
  mockGetServerSession: vi.fn(),
  mockPrisma: {
    studioProject: { findUnique: vi.fn() },
  },
  mockGenerateStudioImage: vi.fn(),
  mockComposePage: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/studio/image-gen", () => ({
  generateStudioImage: mockGenerateStudioImage,
  preencodeComicBatchPrompts: vi.fn(async () => {}),
}));
vi.mock("@/lib/studio/page-composer", () => ({
  composeComicPageImage: mockComposePage,
}));

import { POST as postRenderPanel } from "@/app/api/studio/novel-to-comic/render-panel/route";
import { drawPage, type Production } from "@/lib/studio/chapter-production";
import { emptyCheckpoint } from "@/lib/studio/chapter-execution";
import {
  attachStoryboardEventBindings,
  buildServerProjectLedger,
  mergeChapterContinuityLedgerJson,
  resolveSceneContinuity,
} from "@/lib/studio/scene-continuity";

const PROJ_ID = "11111111-1111-4111-8111-111111111111";
const CH1_ID = "22222222-2222-4222-8222-222222222221";
const CH2_ID = "22222222-2222-4222-8222-222222222222";
const CH3_ID = "22222222-2222-4222-8222-222222222223";
const OTHER_CH_ID = "99999999-9999-4999-8999-999999999999";
const CHAR_AN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const CHAR_MINH_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";

function makeReq(body: unknown) {
  return new NextRequest("http://127.0.0.1:3098/api/studio/novel-to-comic/render-panel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function buildThreeChapterProjectFixture() {
  return {
    id: PROJ_ID,
    userId: "owner-1",
    characters: [
      {
        id: CHAR_AN_ID,
        name: "An",
        alias: "Cô gái áo vàng",
        appearancePromptEn: "young Vietnamese woman, two amber eyes, short brown bob hair, yellow raincoat",
        avatarUrl: "/uploads/forge_an_v1.jpg",
      },
      {
        id: CHAR_MINH_ID,
        name: "Minh",
        alias: "Kỹ thuật viên",
        appearancePromptEn: "young Vietnamese man, blue eyes, short black hair, navy blue jacket",
        avatarUrl: "/uploads/forge_minh_v1.jpg",
      },
    ],
    comicChapters: [
      {
        id: CH1_ID,
        chapterNumber: 1,
        title: "Chương 1: Vé đồng & sóng bộ đàm",
        continuityLedgerJson: JSON.stringify({
          timelineVersion: 2,
          panelEventMap: { panel_1: "ch1_ev1" },
          events: [
            {
              id: "ch1_ev1",
              chapterNumber: 1,
              narrativeOrder: 1,
              storyTime: 10,
              mutations: [{ kind: "acquire_prop", characterId: CHAR_AN_ID, propId: "brass_ticket", unique: true }],
            },
          ],
        }),
      },
      {
        id: CH2_ID,
        chapterNumber: 2,
        title: "Chương 2: Trao vé & bị thương cổ tay trái",
        continuityLedgerJson: JSON.stringify({
          timelineVersion: 2,
          panelEventMap: { panel_1: "ch2_ev1_handover", panel_2: "ch2_ev2_injury" },
          events: [
            {
              id: "ch2_ev1_handover",
              chapterNumber: 2,
              narrativeOrder: 2,
              storyTime: 20,
              mutations: [
                {
                  kind: "transfer_prop",
                  fromCharacterId: CHAR_AN_ID,
                  toCharacterId: CHAR_MINH_ID,
                  propId: "brass_ticket",
                  unique: true,
                },
              ],
            },
            {
              id: "ch2_ev2_injury",
              chapterNumber: 2,
              narrativeOrder: 3,
              storyTime: 20, // SAME storyTime as ch2_ev1_handover, later narrativeOrder!
              mutations: [{ kind: "add_injury", characterId: CHAR_AN_ID, injury: "left_wrist_bandage" }],
            },
          ],
        }),
      },
      {
        id: CH3_ID,
        chapterNumber: 3,
        title: "Chương 3: Băng tay trái & hồi tưởng trước tai nạn",
        continuityLedgerJson: JSON.stringify({
          timelineVersion: 2,
          panelEventMap: { panel_1: "ch3_ev1_present", panel_2: "ch3_ev2_flashback" },
          events: [
            {
              id: "ch3_ev1_present",
              chapterNumber: 3,
              narrativeOrder: 4,
              storyTime: 30,
              mutations: [],
            },
            {
              id: "ch3_ev2_flashback",
              chapterNumber: 3,
              narrativeOrder: 5,
              storyTime: 5, // BEFORE Ch1/Ch2 accident -> NO bandage, NO ticket yet!
              isFlashback: true,
              mutations: [],
            },
          ],
        }),
      },
    ],
  };
}

describe("V43.1 R11-R13 Continuity & EventId Regression (B2 + B4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerSession.mockResolvedValue({ user: { id: "owner-1", role: 0 } });
    mockGenerateStudioImage.mockResolvedValue({
      imageUrl: "/uploads/mock_rendered.jpg",
      model: "animagine-xl-4.0",
      provider: "local-sdxl",
      seed: 4301,
      width: 768,
      height: 1024,
      latencyMs: 3200,
      cached: false,
      faces: [],
    });
    mockComposePage.mockResolvedValue({
      imageUrl: "/uploads/mock_composed.jpg",
      rawImageUrl: "/uploads/mock_raw.jpg",
      panelBounds: [],
    });
  });

  it("blocks nonexistent explicit eventId (panel_1) with HTTP 404 BEFORE GPU (never HTTP 500)", async () => {
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(buildThreeChapterProjectFixture());
    const res = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH1_ID,
        eventId: "panel_1",
        timelineVersion: 2,
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An standing on rainy platform 4",
        aspectRatio: "3:4",
      })
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.code).toBe("UNKNOWN_EVENT_ID");
    expect(mockGenerateStudioImage).not.toHaveBeenCalled();
  });

  it("rejects stale timelineVersion (409), wrong chapterId (404), cross-project charId (400), and future event (409) BEFORE GPU", async () => {
    // 1. Stale timelineVersion 1 vs server 2
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(buildThreeChapterProjectFixture());
    const staleRes = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH1_ID,
        eventId: "ch1_ev1",
        timelineVersion: 1,
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An on platform",
        aspectRatio: "3:4",
      })
    );
    expect(staleRes.status).toBe(409);
    const staleBody = await staleRes.json();
    expect(staleBody.code).toBe("TIMELINE_VERSION_CONFLICT");
    expect(staleBody.serverTimelineVersion).toBe(2);

    // 2. Chapter not belonging to this project
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(buildThreeChapterProjectFixture());
    const wrongChRes = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: OTHER_CH_ID,
        eventId: "ch1_ev1",
        timelineVersion: 2,
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An on platform",
        aspectRatio: "3:4",
      })
    );
    expect(wrongChRes.status).toBe(404);
    expect((await wrongChRes.json()).code).toBe("CHAPTER_NOT_IN_PROJECT");

    // 3. Cross-project character ID leak
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(buildThreeChapterProjectFixture());
    const alienCharRes = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH1_ID,
        eventId: "ch1_ev1",
        timelineVersion: 2,
        visibleCharacterIds: ["cccccccc-cccc-4ccc-8ccc-cccccccccccc"],
        imagePromptEn: "Alien character",
        aspectRatio: "3:4",
      })
    );
    expect(alienCharRes.status).toBe(400);
    expect((await alienCharRes.json()).code).toBe("UNKNOWN_CHARACTER_ID");

    // 4. Future event from Chapter 2 requested in Chapter 1
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(buildThreeChapterProjectFixture());
    const futureRes = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH1_ID,
        eventId: "ch2_ev2_injury",
        timelineVersion: 2,
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An in chapter 1",
        aspectRatio: "3:4",
      })
    );
    expect(futureRes.status).toBe(409);
    expect((await futureRes.json()).code).toBe("FUTURE_EVENT_FORBIDDEN");
    expect(mockGenerateStudioImage).not.toHaveBeenCalled();
  });

  it("handles legacy projects without ledger intentionally (legacy_baseline) while still rejecting bogus explicit eventId", async () => {
    const legacyFixture = {
      id: PROJ_ID,
      userId: "owner-1",
      characters: [
        {
          id: CHAR_AN_ID,
          name: "An",
          alias: null,
          appearancePromptEn: "young woman in yellow raincoat",
          avatarUrl: "/uploads/legacy_an.jpg",
        },
      ],
      comicChapters: [{ id: CH1_ID, chapterNumber: 1, title: "Chap 1", continuityLedgerJson: null }],
    };

    // Omitted eventId -> intentional legacy_baseline succeeds
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(legacyFixture);
    const okRes = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH1_ID,
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An waiting in the rain",
        aspectRatio: "3:4",
      })
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.directionTrace.resolutionMode).toBe("legacy_baseline");
    expect(okBody.directionTrace.referenceImageUrlsUsed).toEqual(["/uploads/legacy_an.jpg"]);

    // Explicit bogus eventId on legacy project -> 404 UNKNOWN_EVENT_ID (not 500, not masked!)
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(legacyFixture);
    const badRes = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH1_ID,
        eventId: "panel_1",
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An waiting in the rain",
        aspectRatio: "3:4",
      })
    );
    expect(badRes.status).toBe(404);
    expect((await badRes.json()).code).toBe("UNKNOWN_EVENT_ID");
  });

  it("resolves two chapters BOTH having panel 1, same-storyTime ordering, duplicate aliases, and B4 3-chapter + flashback continuity", async () => {
    const fixture = buildThreeChapterProjectFixture();
    const serverData = buildServerProjectLedger(fixture);

    // Ch1 panelNumber=1 (via persisted panelEventMap -> ch1_ev1): An holds brass_ticket, Minh offscreen radio
    const ch1p1 = resolveSceneContinuity({
      serverData,
      chapterId: CH1_ID,
      panelNumber: 1,
      requestedTimelineVersion: 2,
      visibleCharacterIds: [CHAR_AN_ID],
      offscreenCharacterIds: [CHAR_MINH_ID],
    });
    expect(ch1p1.ok).toBe(true);
    if (ch1p1.ok) {
      expect(ch1p1.effectiveEventId).toBe("ch1_ev1");
      expect(ch1p1.resolvedStates[CHAR_AN_ID].propIds).toEqual(["brass_ticket"]);
      expect(ch1p1.resolvedStates[CHAR_AN_ID].injuries).toEqual([]);
      expect(ch1p1.resolvedStates[CHAR_MINH_ID]).toBeUndefined();
    }

    // Ch2 panelNumber=1 (same storyTime=20, narrativeOrder=2 -> ch2_ev1_handover): Minh now holds brass_ticket, An NOT YET bandaged (narrativeOrder=3 must NOT leak backward!)
    const ch2p1 = resolveSceneContinuity({
      serverData,
      chapterId: CH2_ID,
      panelNumber: 1,
      requestedTimelineVersion: 2,
      visibleCharacterIds: [CHAR_AN_ID, CHAR_MINH_ID],
    });
    expect(ch2p1.ok).toBe(true);
    if (ch2p1.ok) {
      expect(ch2p1.effectiveEventId).toBe("ch2_ev1_handover");
      expect(ch2p1.resolvedStates[CHAR_AN_ID].propIds).toEqual([]);
      expect(ch2p1.resolvedStates[CHAR_MINH_ID].propIds).toEqual(["brass_ticket"]);
      expect(ch2p1.resolvedStates[CHAR_AN_ID].injuries).toEqual([]);
    }

    // Ch2 panelNumber=2 (same storyTime=20, narrativeOrder=3 -> ch2_ev2_injury): An gets left_wrist_bandage
    const ch2p2 = resolveSceneContinuity({
      serverData,
      chapterId: CH2_ID,
      panelNumber: 2,
      requestedTimelineVersion: 2,
      visibleCharacterIds: [CHAR_AN_ID],
    });
    expect(ch2p2.ok).toBe(true);
    if (ch2p2.ok) {
      expect(ch2p2.resolvedStates[CHAR_AN_ID].injuries).toEqual(["left_wrist_bandage"]);
    }

    // Ch3 panelNumber=1 (present, storyTime=30): Minh holds brass_ticket, An still bandaged
    const ch3p1 = resolveSceneContinuity({
      serverData,
      chapterId: CH3_ID,
      panelNumber: 1,
      requestedTimelineVersion: 2,
      visibleCharacterIds: [CHAR_AN_ID, CHAR_MINH_ID],
    });
    expect(ch3p1.ok).toBe(true);
    if (ch3p1.ok) {
      expect(ch3p1.resolvedStates[CHAR_MINH_ID].propIds).toEqual(["brass_ticket"]);
      expect(ch3p1.resolvedStates[CHAR_AN_ID].injuries).toEqual(["left_wrist_bandage"]);
    }

    // Ch3 panelNumber=2 (flashback, storyTime=5): An has NO bandage and NO ticket
    const ch3Flashback = resolveSceneContinuity({
      serverData,
      chapterId: CH3_ID,
      panelNumber: 2,
      requestedTimelineVersion: 2,
      visibleCharacterIds: [CHAR_AN_ID],
    });
    expect(ch3Flashback.ok).toBe(true);
    if (ch3Flashback.ok) {
      expect(ch3Flashback.effectiveEventId).toBe("ch3_ev2_flashback");
      expect(ch3Flashback.resolvedStates[CHAR_AN_ID].injuries).toEqual([]);
      expect(ch3Flashback.resolvedStates[CHAR_AN_ID].propIds).toEqual([]);
    }

    // Duplicate alias check -> returns 409 AMBIGUOUS_CHARACTER_ALIAS instead of guessing
    const dupLedger = buildServerProjectLedger({
      characters: [
        { id: CHAR_AN_ID, name: "An", alias: "Đặc vụ", appearancePromptEn: "woman" },
        { id: CHAR_MINH_ID, name: "Minh", alias: "Đặc vụ", appearancePromptEn: "man" },
      ],
      comicChapters: fixture.comicChapters,
    });
    expect(dupLedger.duplicateAliases).toContain("đặc vụ");
    const dupRes = resolveSceneContinuity({
      serverData: dupLedger,
      chapterId: CH1_ID,
      eventId: "ch1_ev1",
      requestedTimelineVersion: 2,
      visibleCharacterAliases: ["Đặc vụ"],
    });
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      expect(dupRes.httpStatus).toBe(409);
      expect(dupRes.code).toBe("AMBIGUOUS_CHARACTER_ALIAS");
    }
  });

  it("ensures UI -> API (render-panel) and Background Worker (drawPage) resolve the EXACT same character state for Ch3 present vs flashback", async () => {
    const fixture = buildThreeChapterProjectFixture();
    const serverLedger = buildServerProjectLedger(fixture);

    // Path 1: UI -> API for Ch3 panel 1 (present: An bandaged) & panel 2 (flashback: uninjured)
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(fixture);
    const apiPresent = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH3_ID,
        panelNumber: 1,
        timelineVersion: 2,
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An standing under station roof in rain",
        aspectRatio: "3:4",
      })
    );
    expect(apiPresent.status).toBe(200);
    const apiPresentBody = await apiPresent.json();
    expect(apiPresentBody.directionTrace.effectiveEventId).toBe("ch3_ev1_present");
    expect(String(apiPresentBody.directionTrace.resolvedPromptEn)).toContain("left wrist bandage");

    mockPrisma.studioProject.findUnique.mockResolvedValueOnce(fixture);
    const apiFlashback = await postRenderPanel(
      makeReq({
        projectId: PROJ_ID,
        chapterId: CH3_ID,
        panelNumber: 2,
        timelineVersion: 2,
        visibleCharacterIds: [CHAR_AN_ID],
        imagePromptEn: "An smiling in bright sunlight before the storm",
        aspectRatio: "3:4",
      })
    );
    expect(apiFlashback.status).toBe(200);
    const apiFlashbackBody = await apiFlashback.json();
    expect(apiFlashbackBody.directionTrace.effectiveEventId).toBe("ch3_ev2_flashback");
    expect(String(apiFlashbackBody.directionTrace.resolvedPromptEn)).not.toContain("left wrist bandage");

    // Path 2: Background Worker drawPage() for the EXACT same two panels!
    mockGenerateStudioImage.mockClear();
    const cp = emptyCheckpoint();
    cp.scriptsByPage[1] = {
      layout: "webtoon_duo_breath",
      summary: "Ch3 present and flashback",
      panels: [
        {
          prompt: "An standing under station roof in rain",
          dialogue: "Cổ tay trái vẫn còn đau.",
          shot: "medium shot",
          cast: ["An"],
          castIds: [CHAR_AN_ID],
          seed: 4310,
          scene: 1,
          sceneCategory: "character",
          speaker: "An",
          eventId: "ch3_ev1_present",
          timelineVersion: 2,
        },
        {
          prompt: "An smiling in bright sunlight before the storm",
          dialogue: "Ngày xưa trời nắng đẹp.",
          shot: "medium shot",
          cast: ["An"],
          castIds: [CHAR_AN_ID],
          seed: 4311,
          scene: 1,
          sceneCategory: "character",
          speaker: "An",
          eventId: "ch3_ev2_flashback",
          timelineVersion: 2,
        },
      ],
    };

    const prod = {
      projectId: PROJ_ID,
      chapterId: CH3_ID,
      approved: true,
      intent: "create",
      formatPreset: "webtoon_episode",
      renderMode: "fast_all",
      adaptiveResolution: true,
      artStyle: "manhwa_color",
      lockedCharacterIds: [CHAR_AN_ID],
      localOnly: false,
      beatSheet: {
        chapterTitleVi: "Chương 3",
        arcTitle: "Bến Đêm",
        colorMood: "rainy twilight",
        totalPlannedPages: 1,
        estimatedPanels: 2,
        scenes: [
          {
            sceneIndex: 1,
            sceneTitleVi: "Sân ga",
            locationAnchorEn: "rainy train platform",
            pageStart: 1,
            pageEnd: 1,
            castNames: ["An"],
            keyDialogueBeatVi: "",
          },
        ],
        pagePlan: {
          direction: "vertical",
          pages: [{ pageNumber: 1, layout: "webtoon_duo_breath", panelCount: 2 }],
        },
      },
    } as unknown as Production;

    const castRows = fixture.characters.map((c) => ({
      ...c,
      projectId: PROJ_ID,
      userId: "owner-1",
      role: "Protagonist",
      personality: null,
      userPromptVi: "",
      seed: 4301,
      variantsJson: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    await drawPage(prod, cp, 1, "owner-1", castRows as never, false, async () => {}, "page-ch3-1", serverLedger);

    expect(mockGenerateStudioImage).toHaveBeenCalledTimes(2);
    const workerPresentPrompt = String(mockGenerateStudioImage.mock.calls[0]?.[0]?.prompt || "");
    const workerFlashbackPrompt = String(mockGenerateStudioImage.mock.calls[1]?.[0]?.prompt || "");
    expect(workerPresentPrompt).toContain("left wrist bandage");
    expect(workerFlashbackPrompt).not.toContain("left wrist bandage");
  });

  it("preserves events/timelineVersion/panelEventMap on worker commit and attaches storyboard bindings cleanly", () => {
    const fixture = buildThreeChapterProjectFixture();
    const serverLedger = buildServerProjectLedger(fixture);

    // attachStoryboardEventBindings binds ch1_ev1 for Ch1 and null for legacy
    const ch1Bound = attachStoryboardEventBindings([{ panelNumber: 1 }], serverLedger, CH1_ID);
    expect(ch1Bound[0].eventId).toBe("ch1_ev1");
    expect(ch1Bound[0].timelineVersion).toBe(2);

    const legacyLedger = buildServerProjectLedger({
      characters: fixture.characters,
      comicChapters: [{ id: CH1_ID, chapterNumber: 1, continuityLedgerJson: null }],
    });
    const legacyBound = attachStoryboardEventBindings([{ panelNumber: 1 }], legacyLedger, CH1_ID);
    expect(legacyBound[0].eventId).toBeNull();
    expect(legacyBound[0].timelineVersion).toBeNull();

    // mergeChapterContinuityLedgerJson keeps events/timelineVersion/panelEventMap intact
    const merged = JSON.parse(
      mergeChapterContinuityLedgerJson(fixture.comicChapters[0].continuityLedgerJson, {
        lastPageSummaryVi: "Trang 1 hoàn tất",
      })
    );
    expect(merged.timelineVersion).toBe(2);
    expect(merged.events).toHaveLength(1);
    expect(merged.panelEventMap).toEqual({ panel_1: "ch1_ev1" });
    expect(merged.lastPageSummaryVi).toBe("Trang 1 hoàn tất");
  });
});
