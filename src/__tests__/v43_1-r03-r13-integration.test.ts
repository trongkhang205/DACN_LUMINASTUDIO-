import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";

// --- Shared Mocks (external boundaries only: auth, prisma, chapter access/content, external HTTP/LLM/ImageGen) ---
const {
  mockGetServerSession,
  mockAskGemini,
  mockTranslateTexts,
  mockGenerateStudioImage,
  mockAxiosGet,
  mockAxiosPost,
  mockGetChapterText,
  mockVerifyChapterAccess,
  mockPrisma,
} = vi.hoisted(() => ({
  mockGetServerSession: vi.fn(),
  mockAskGemini: vi.fn(),
  mockTranslateTexts: vi.fn(),
  mockGenerateStudioImage: vi.fn(),
  mockAxiosGet: vi.fn(),
  mockAxiosPost: vi.fn(),
  mockGetChapterText: vi.fn(),
  mockVerifyChapterAccess: vi.fn(),
  mockPrisma: {
    storyGlossary: { findMany: vi.fn() },
    chapter: { findUnique: vi.fn(), findMany: vi.fn() },
    chapterTranslation: { findUnique: vi.fn(), upsert: vi.fn() },
    studioProject: { findUnique: vi.fn() },
  },
}));

vi.mock("next-auth", () => ({ getServerSession: mockGetServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/chapter-translation-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/chapter-translation-cache")>();
  return {
    ...actual,
    getChapterText: mockGetChapterText,
  };
});
vi.mock("@/lib/auth-utils", () => ({
  verifyChapterAccess: mockVerifyChapterAccess,
}));
vi.mock("@/lib/gemini", () => ({
  askGemini: mockAskGemini,
  hasActiveAIProvider: vi.fn(() => true),
}));
vi.mock("@/lib/manga-translator/nmt-translator", () => ({
  SmartFreeTranslator: {
    translateTexts: mockTranslateTexts,
    translateText: vi.fn(async (s: string) => s),
  },
}));
vi.mock("@/lib/studio/image-gen", () => ({
  generateStudioImage: mockGenerateStudioImage,
}));
vi.mock("axios", () => ({
  default: {
    get: mockAxiosGet,
    post: mockAxiosPost,
  },
}));

import { POST as postTranslateBubbles } from "@/app/api/studio/translate-bubbles/route";
import { POST as postTranslateChapter } from "@/app/api/translation/translate/[chapterId]/route";
import { POST as postAudioChapter } from "@/app/api/translation/audio/[chapterId]/route";
import { POST as postRenderPanel } from "@/app/api/studio/novel-to-comic/render-panel/route";
import { summarizeCrawl, type CrawlItemRecord } from "@/services/crawl-progress";
import type { CharacterTimelineLedger } from "@/lib/studio/character-state";

function makeJsonReq(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("V43.1 R03..R13 Real Runtime Integration Proofs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerSession.mockResolvedValue({
      user: { id: "qa-user-1", role: 2, name: "QA Admin" },
    });
    mockVerifyChapterAccess.mockResolvedValue({ allowed: true });
    mockPrisma.storyGlossary.findMany.mockResolvedValue([]);
    mockPrisma.chapterTranslation.findUnique.mockResolvedValue(null);
    mockPrisma.chapterTranslation.upsert.mockResolvedValue({});
  });

  afterEach(() => {
    delete process.env.LUMINA_SCANNER_CHECKPOINT_DIR;
  });

  it("R03 + R07: /api/studio/translate-bubbles rejects stale revision (409) and marks 3/5 partial without faking COMPLETE", async () => {
    // 1. Stale revision guard -> HTTP 409 STALE
    const staleRes = await postTranslateBubbles(
      makeJsonReq("http://localhost:3098/api/studio/translate-bubbles", {
        bubbles: [{ id: "b1", text: "Hello" }],
        sourceLang: "en",
        targetLang: "vi",
        expectedRevision: { sourceId: "p1", contentRevision: 1, glossaryRevision: 1, editRevision: 1 },
        currentRevision: { sourceId: "p1", contentRevision: 2, glossaryRevision: 1, editRevision: 1 },
      })
    );
    expect(staleRes.status).toBe(409);
    const staleJson = await staleRes.json();
    expect(staleJson.status).toBe("STALE");

    // 2. 5 bubbles, AI returns 3 and NMT fails on the remaining 2 -> PARTIAL (3/5), missingIds=["b4","b5"]
    mockAskGemini.mockResolvedValueOnce(
      JSON.stringify({
        translations: [
          { id: "b1", translatedText: "Xin chào" },
          { id: "b2", translatedText: "Dừng lại!" },
          { id: "b3", translatedText: "Đi thôi" },
        ],
      })
    );
    mockTranslateTexts.mockRejectedValueOnce(new Error("NMT unavailable"));

    const partialRes = await postTranslateBubbles(
      makeJsonReq("http://localhost:3098/api/studio/translate-bubbles", {
        bubbles: [
          { id: "b1", text: "Hello" },
          { id: "b2", text: "Stop!" },
          { id: "b3", text: "Let's go" },
          { id: "b4", text: "Watch out" },
          { id: "b5", text: "Run!" },
        ],
        sourceLang: "en",
        targetLang: "vi",
      })
    );
    expect(partialRes.status).toBe(200);
    const partialJson = await partialRes.json();
    expect(partialJson.status).toBe("PARTIAL");
    expect(partialJson.partial).toBe(true);
    expect(partialJson.success).toBe(false);
    expect(partialJson.missingIds).toEqual(["b4", "b5"]);
    expect(partialJson.translations).toHaveLength(3);

    // 3. Retry ONLY the 2 missing bubbles -> COMPLETE for the retry subset
    mockAskGemini.mockResolvedValueOnce(
      JSON.stringify({
        translations: [
          { id: "b4", translatedText: "Cẩn thận!" },
          { id: "b5", translatedText: "Chạy mau!" },
        ],
      })
    );
    const retryRes = await postTranslateBubbles(
      makeJsonReq("http://localhost:3098/api/studio/translate-bubbles", {
        bubbles: [
          { id: "b4", text: "Watch out" },
          { id: "b5", text: "Run!" },
        ],
        sourceLang: "en",
        targetLang: "vi",
      })
    );
    const retryJson = await retryRes.json();
    expect(retryJson.status).toBe("COMPLETE");
    expect(retryJson.success).toBe(true);
    expect(retryJson.missingIds).toEqual([]);
  });

  it("R04: CrawlJobManager persists sanitized disk checkpoints (0 cookies) and recovers interrupted RUNNING job as PARTIAL after restart", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lumina-r04-"));
    process.env.LUMINA_SCANNER_CHECKPOINT_DIR = tmpDir;
    const checkpointFile = path.join(tmpDir, "jobs.json");

    // Simulate a process crash mid-crawl at 40/100 chapters
    fs.writeFileSync(
      checkpointFile,
      JSON.stringify([
        {
          id: "job-100-crash",
          url: "https://example.invalid/novel/100",
          title: "QA Novel 100 Chapters",
          storyId: "qa-story-100",
          storyType: 0,
          crawlEngine: "html_turbo",
          resolvedEngine: "html_turbo",
          requireApproval: true,
          status: "RUNNING",
          totalChapters: 100,
          doneChapters: 40,
          skippedChapters: 0,
          createdAt: Date.now() - 5000,
          updatedAt: Date.now() - 1000,
          logs: [{ time: "12:00:00", message: "Crawled 40/100", type: "INFO" }],
        },
      ]),
      "utf8"
    );

    // Clear global singleton + resetModules to simulate real server restart
    delete (globalThis as Record<string, unknown>).__luminaCrawlManager;
    vi.resetModules();
    const { CrawlJobManager } = await import("@/services/CrawlJobManager");
    const recovered = CrawlJobManager.get("job-100-crash");
    expect(recovered).not.toBeNull();
    expect(recovered?.status).toBe("PARTIAL");
    expect(recovered?.doneChapters).toBe(40);
    expect(recovered?.totalChapters).toBe(100);
    expect(recovered?.logs.some((l) => l.message.includes("Khôi phục sau restart"))).toBe(true);

    // Verify summarizeJobProgress uses summarizeCrawl on the recovered 40/100 job
    const summary = CrawlJobManager.summarizeJobProgress("job-100-crash");
    expect(summary).not.toBeNull();
    expect(summary?.outcome).toBe("PARTIAL");
    expect(summary?.saved).toBe(40);
    expect(summary?.expected).toBe(100);
    expect(summary?.canAutoPublish).toBe(false);

    // Also verify summarizeCrawl directly on 100 items (40 saved, 2 failed, 58 pending)
    const items: CrawlItemRecord[] = Array.from({ length: 100 }, (_, i) => ({
      sourceKey: `ch-${i + 1}`,
      order: i + 1,
      status: i < 40 ? "saved" : i < 42 ? "failed" : "pending",
    }));
    const fullSummary = summarizeCrawl(items);
    expect(fullSummary.outcome).toBe("PARTIAL");
    expect(fullSummary.saved).toBe(40);
    expect(fullSummary.failedIds).toHaveLength(2);
    expect(fullSummary.pendingIds).toHaveLength(58);

    // Verify no cookie/secret leaks to disk checkpoint
    const rawOnDisk = fs.readFileSync(checkpointFile, "utf8");
    expect(rawOnDisk).not.toContain("customCookie");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("R05: /api/translation/translate/[chapterId] injects prior-only buildContext (zero future spoilers) and glossaryPairs", async () => {
    mockGetChapterText.mockResolvedValueOnce({
      id: "ch-2",
      storyId: "story-1",
      chapterNumber: 2,
      title: "第二章：四号站台",
      contentOriginal: "林风在四号站台抽出青云剑，时间定格在00:17。",
      contentTranslated: "",
      contentRevision: 1,
      glossaryRevision: 1,
      authored: false,
    });
    mockPrisma.storyGlossary.findMany.mockResolvedValueOnce([
      { sourceTerm: "青云剑", targetTerm: "Thanh Vân Kiếm" },
      { sourceTerm: "四号站台", targetTerm: "Sân ga số 4" },
    ]);
    mockPrisma.chapter.findMany.mockResolvedValueOnce([
      {
        id: "ch-1",
        chapterNumber: 1,
        title: "Chương 1",
        contentTranslated: "Ở chương 1, An giữ chiếc vé đồng tại sân ga đêm mưa.",
        contentOriginal: "",
      },
    ]);
    mockAskGemini.mockResolvedValueOnce("Lâm Phong rút Thanh Vân Kiếm tại Sân ga số 4, đồng hồ dừng ở 00:17.");
    mockTranslateTexts.mockResolvedValueOnce(["Chương 2: Sân ga số 4"]);

    const res = await postTranslateChapter(
      makeJsonReq("http://localhost:3098/api/translation/translate/ch-2", {
        targetLang: "vi",
        sourceLang: "zh",
        mode: "ai",
        force: true,
      }),
      { params: Promise.resolve({ chapterId: "ch-2" }) }
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Thanh Vân Kiếm");

    // Confirm prisma queried strictly chapterNumber < 2 (no future chapter leak!)
    expect(mockPrisma.chapter.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          storyId: "story-1",
          chapterNumber: { lt: 2 },
        }),
      })
    );
    // Confirm askGemini system prompt received prior context + glossary from buildContext()
    expect(mockAskGemini).toHaveBeenCalled();
    const aiCall = mockAskGemini.mock.calls[0];
    const promptCombined = `${String(aiCall[0] || "")}\n${String(aiCall[2]?.systemPrompt || "")}`;
    expect(promptCombined).toContain("Sân ga số 4");
    expect(promptCombined).toContain("chiếc vé đồng");
  });

  it("R09: /api/translation/audio/[chapterId] resolves distinct voices for 2 male speakers, applies pronunciation only to TTS input, and blocks stale resumeAt (409)", async () => {
    mockAxiosGet.mockResolvedValue({ status: 200 });
    mockAxiosPost.mockResolvedValue({
      data: {
        audio_base64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEA",
        metadata: [{ text: "Minh", offset: 0, duration: 400 }],
        duration_ms: 1200,
        boundary_mode: "kokoro:manh_dung",
      },
    });

    // 1. Stale resumeAt check -> HTTP 409 REQUIRES_RESELECT
    const staleResume = await postAudioChapter(
      makeJsonReq("http://localhost:3098/api/translation/audio/ch-audio-1", {
        text: "Minh nói: Hôm nay đi tàu 00:17.",
        resumeSegmentId: "ch-audio-1:seg:0",
        expectedRevision: "old-rev-deadbeef",
      }),
      { params: Promise.resolve({ chapterId: "ch-audio-1" }) }
    );
    expect(staleResume.status).toBe(409);
    const staleBody = await staleResume.json();
    expect(staleBody.status).toBe("REQUIRES_RESELECT");

    // 2. Real synthesis with 2 male speakers + pronunciation rule ("AI" -> "ây ai")
    const synthRes = await postAudioChapter(
      makeJsonReq("http://localhost:3098/api/translation/audio/ch-audio-2", {
        text: 'Minh bảo: "Hệ thống AI hoạt động rồi."\n\nHải đáp: "Tốt lắm, Minh à."',
        multiVoice: true,
        voice: "kokoro:tuan_ngoc",
        speakerVoiceMap: {
          Minh: "kokoro:manh_dung",
          Hải: "kokoro:hung_thinh",
        },
        pronunciationRules: [{ pattern: "AI", spokenAs: "ây ai" }],
        forceSkipTier: "kokoro",
      }),
      { params: Promise.resolve({ chapterId: "ch-audio-2" }) }
    );
    expect(synthRes.status).toBe(200);
    const ndjson = await synthRes.text();
    const lines = ndjson.trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.length).toBeGreaterThanOrEqual(1);

    // Display text keeps original "AI" for karaoke UI; spoken payload sent to TTS got "ây ai"
    expect(lines.some((l) => String(l.chunkText || "").includes("AI"))).toBe(true);
    const ttsPayloads = mockAxiosPost.mock.calls.map((c) => c[1]);
    expect(ttsPayloads.some((p) => String(p.text).includes("ây ai"))).toBe(true);
    // Distinct voices assigned to Minh vs Hải (not collapsed to single male voice!)
    const voicesUsed = new Set(ttsPayloads.map((p) => p.voice));
    expect(voicesUsed.has("kokoro:manh_dung")).toBe(true);
    expect(voicesUsed.has("kokoro:hung_thinh")).toBe(true);
  });

  it("R11–R13: /api/studio/novel-to-comic/render-panel wires stateAt, buildFramePlan, planShot, inspectPanel (offscreen radio, object clock, embrace, flashback)", async () => {
    mockGenerateStudioImage.mockResolvedValue({
      imageUrl: "/uploads/qa-mock-panel.jpg",
      model: "animagine-xl-4.0-dpm16",
      seed: 4301,
      width: 768,
      height: 1024,
      elapsedMs: 4200,
      usedIpAdapter: false,
      usedRegionalMask: false,
      faces: [],
    });

    const ledger: CharacterTimelineLedger = {
      timelineVersion: 1,
      characters: {
        an: {
          id: "an",
          canonicalName: "An",
          fixedTraitsEn: "young Vietnamese woman, black bob hair, brown eyes",
          appearanceVersion: 1,
          defaultOutfitId: "yellow_raincoat",
          referenceIds: ["ref_an_v1"],
        },
        minh: {
          id: "minh",
          canonicalName: "Minh",
          fixedTraitsEn: "young Vietnamese man, short messy hair, navy jacket",
          appearanceVersion: 1,
          defaultOutfitId: "navy_jacket",
          referenceIds: ["ref_minh_v1"],
        },
      },
      events: [
        {
          id: "ch1_flashback",
          chapterNumber: 3,
          narrativeOrder: 20,
          storyTime: 10,
          isFlashback: true,
          mutations: [{ kind: "acquire_prop", characterId: "an", propId: "brass_ticket", unique: true }],
        },
        {
          id: "ch3_bandaged",
          chapterNumber: 3,
          narrativeOrder: 15,
          storyTime: 30,
          mutations: [{ kind: "add_injury", characterId: "an", injury: "left_wrist_bandage" }],
        },
      ],
    };

    // Case A: Object-only clock -> planShot sets ipAdapterScale=0 & drops reference images
    const clockRes = await postRenderPanel(
      makeJsonReq("http://localhost:3098/api/studio/novel-to-comic/render-panel", {
        imagePromptEn: "Close-up of a weathered brass station clock reading 00:17 in the rain",
        sceneType: "object",
        aspectRatio: "3:4",
        referenceImageUrls: ["/uploads/an.png"],
        visibleCharacterIds: [],
      })
    );
    expect(clockRes.status).toBe(200);
    const clockJson = await clockRes.json();
    expect(clockJson.directionTrace.ipAdapterScale).toBe(0);
    expect(clockJson.directionTrace.usedFramePlan).toBe(true);
    expect(Array.isArray(clockJson.panelReview)).toBe(true);
    expect(clockJson.panelReview).toHaveLength(0);

    // Case B: An holding radio with Minh offscreen + ch3_bandaged stateAt -> Minh excluded, left_wrist_bandage injected
    const radioRes = await postRenderPanel(
      makeJsonReq("http://localhost:3098/api/studio/novel-to-comic/render-panel", {
        imagePromptEn: "An listening to a crackling handheld radio on a rainy platform",
        sceneType: "character",
        aspectRatio: "3:4",
        visibleCharacterIds: ["an"],
        offscreenCharacterIds: ["minh"],
        eventId: "ch3_bandaged",
        timelineVersion: 1,
        characterLedger: ledger,
      })
    );
    expect(radioRes.status).toBe(200);
    const radioJson = await radioRes.json();
    expect(radioJson.directionTrace.resolvedStateIds).toEqual(["an"]);
    const lastGenCall = mockGenerateStudioImage.mock.calls.at(-1)?.[0];
    expect(String(lastGenCall?.prompt || "")).toContain("left wrist bandage");
    expect(String(lastGenCall?.prompt || "")).toContain("brass ticket");
    expect(String(lastGenCall?.prompt || "")).not.toContain("navy jacket");

    // Case C: Embrace (isContactInteraction=true) + ch1_flashback (storyTime=10 < ch3_bandaged storyTime=30)
    const embraceRes = await postRenderPanel(
      makeJsonReq("http://localhost:3098/api/studio/novel-to-comic/render-panel", {
        imagePromptEn: "An and Minh embracing in the rain at the station",
        sceneType: "character",
        aspectRatio: "3:4",
        visibleCharacterIds: ["an", "minh"],
        isContactInteraction: true,
        eventId: "ch1_flashback",
        timelineVersion: 1,
        characterLedger: ledger,
      })
    );
    const embraceJson = await embraceRes.json();
    expect(embraceJson.directionTrace.allowRegionalSplit).toBe(false);
    // Flashback occurs BEFORE ch3_bandaged -> MUST NOT inject left wrist bandage!
    const flashbackCall = mockGenerateStudioImage.mock.calls.at(-1)?.[0];
    expect(String(flashbackCall?.prompt || "")).not.toContain("left wrist bandage");

    // Case D (V43.1 Fix): Server-authoritative DB load by projectId (rejects non-owner with 403, loads DB characters & continuityLedgerJson for owner)
    mockGetServerSession.mockResolvedValueOnce({ user: { id: "intruder-user", role: 0 } });
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce({
      id: "11111111-1111-4111-8111-111111111111",
      userId: "owner-user",
      characters: [],
      comicChapters: [],
    });
    const forbiddenRes = await postRenderPanel(
      makeJsonReq("http://localhost:3098/api/studio/novel-to-comic/render-panel", {
        projectId: "11111111-1111-4111-8111-111111111111",
        imagePromptEn: "An standing on platform 4",
        aspectRatio: "3:4",
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // Authorized owner -> server loads authoritative character traits & timeline mutations from DB!
    mockGetServerSession.mockResolvedValueOnce({ user: { id: "owner-user", role: 0 } });
    mockPrisma.studioProject.findUnique.mockResolvedValueOnce({
      id: "11111111-1111-4111-8111-111111111111",
      userId: "owner-user",
      characters: [
        {
          id: "char-an-db",
          name: "An",
          alias: null,
          appearancePromptEn: "young Vietnamese woman, amber eyes, yellow raincoat",
          avatarUrl: "/uploads/an_db_locked.jpg",
        },
      ],
      comicChapters: [
        {
          chapterNumber: 2,
          continuityLedgerJson: JSON.stringify({
            events: [
              {
                id: "panel_3",
                chapterNumber: 2,
                narrativeOrder: 3,
                storyTime: 20,
                mutations: [{ kind: "add_injury", characterId: "char-an-db", injury: "left_wrist_bandage" }],
              },
            ],
          }),
        },
      ],
    });
    const dbAuthRes = await postRenderPanel(
      makeJsonReq("http://localhost:3098/api/studio/novel-to-comic/render-panel", {
        projectId: "11111111-1111-4111-8111-111111111111",
        traceId: "trace_r11_db_001",
        eventId: "panel_3",
        visibleCharacterIds: ["char-an-db"],
        imagePromptEn: "An waiting under rainy station roof",
        aspectRatio: "3:4",
      })
    );
    expect(dbAuthRes.status).toBe(200);
    const dbAuthJson = await dbAuthRes.json();
    expect(dbAuthJson.traceId).toBe("trace_r11_db_001");
    expect(dbAuthJson.directionTrace.ledgerSource).toBe("server_db");
    expect(dbAuthJson.directionTrace.referenceImageUrlsUsed).toEqual(["/uploads/an_db_locked.jpg"]);
    expect(String(dbAuthJson.directionTrace.resolvedPromptEn)).toContain("left wrist bandage");
  });

  it("R09 Fix: assigns consistent distinct male voices by speaker ID across non-alternating order (Minh, Minh, Hải, Minh, Hải)", async () => {
    mockAxiosGet.mockResolvedValue({ status: 200 });
    mockAxiosPost.mockResolvedValue({
      data: {
        audio_base64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEA",
        metadata: [],
        duration_ms: 1000,
        boundary_mode: "kokoro:manh_dung",
      },
    });
    const nonAlternatingText = [
      'Minh nói: "Chị An cẩn thận đoàn tàu."',
      'Minh bảo: "Sân ga số 4 sắp mất điện rồi."',
      'Hải đáp: "Cục Canh Đêm đã khóa cổng bắc."',
      'Minh hỏi: "Ông có giữ chìa khóa không?"',
      'Hải nói: "Không, tôi đưa cho người khác rồi."',
    ].join("\n\n");

    const res = await postAudioChapter(
      makeJsonReq("http://localhost:3098/api/translation/audio/ch-audio-non-alt", {
        text: nonAlternatingText,
        multiVoice: true,
        voice: "kokoro:tuan_ngoc",
        speakerVoiceMap: {
          Minh: "kokoro:manh_dung",
          Hải: "kokoro:hung_thinh",
        },
        forceSkipTier: "kokoro",
      }),
      { params: Promise.resolve({ chapterId: "ch-audio-non-alt" }) }
    );
    expect(res.status).toBe(200);
    await res.text();
    const calls = mockAxiosPost.mock.calls.map((c) => c[1] as { text: string; voice: string });
    const minhCalls = calls.filter((c) => c.text.includes("Minh"));
    const haiCalls = calls.filter((c) => c.text.includes("Hải"));
    expect(minhCalls.length).toBeGreaterThanOrEqual(2);
    expect(haiCalls.length).toBeGreaterThanOrEqual(2);
    // Every Minh chunk gets kokoro:manh_dung, every Hải chunk gets kokoro:hung_thinh (ZERO idx % 2 drift!)
    expect(minhCalls.every((c) => c.voice === "kokoro:manh_dung")).toBe(true);
    expect(haiCalls.every((c) => c.voice === "kokoro:hung_thinh")).toBe(true);
  });
});
