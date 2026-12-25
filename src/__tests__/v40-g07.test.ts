import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  buildStableMangaPageAnchorId,
  canTabAdvanceAfterConflict,
  formatProgressAnchor,
  parseProgressAnchor,
  resolveRestoreTargetWithNotice,
  type ReadingProgressSnapshot,
} from "@/lib/reading-progress";
import {
  claimExclusiveAudioStream,
  createDubbingPlaybackLedger,
  markDubbingSegmentFailed,
  markDubbingSegmentHeard,
  normalizeTextForVietnameseSpeech,
  subscribeExclusiveAudioStream,
} from "@/lib/studio/dubbing";
import {
  foldVietnameseText,
  resolveSafeAuthCallbackUrl,
  searchAndPaginateStories,
} from "@/lib/vietnamese-search";

const mockSession = vi.fn();
const mockStoryFindMany = vi.fn();
const mockStoryFindUnique = vi.fn();
const mockBookmarkFindMany = vi.fn();
const mockBookmarkFindFirst = vi.fn();
const mockBookmarkDeleteMany = vi.fn();
const mockBookmarkCreate = vi.fn();
const mockHistoryFindMany = vi.fn();
const mockHistoryFindFirst = vi.fn();
const mockHistoryFindUnique = vi.fn();
const mockHistoryDeleteMany = vi.fn();
const mockCommentFindMany = vi.fn();
const mockChapterFindFirst = vi.fn();

vi.mock("next-auth", () => ({ getServerSession: () => mockSession() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    story: {
      findMany: (...a: unknown[]) => mockStoryFindMany(...a),
      findUnique: (...a: unknown[]) => mockStoryFindUnique(...a),
    },
    bookmark: {
      findMany: (...a: unknown[]) => mockBookmarkFindMany(...a),
      findFirst: (...a: unknown[]) => mockBookmarkFindFirst(...a),
      deleteMany: (...a: unknown[]) => mockBookmarkDeleteMany(...a),
      create: (...a: unknown[]) => mockBookmarkCreate(...a),
    },
    readingHistory: {
      findMany: (...a: unknown[]) => mockHistoryFindMany(...a),
      findFirst: (...a: unknown[]) => mockHistoryFindFirst(...a),
      findUnique: (...a: unknown[]) => mockHistoryFindUnique(...a),
      deleteMany: (...a: unknown[]) => mockHistoryDeleteMany(...a),
    },
    comment: {
      findMany: (...a: unknown[]) => mockCommentFindMany(...a),
    },
    chapter: {
      findFirst: (...a: unknown[]) => mockChapterFindFirst(...a),
    },
  },
}));

import { GET as searchGet } from "@/app/api/search/route";
import { GET as commentGet } from "@/app/api/user/comment/route";
import { GET as libraryGet } from "@/app/api/user/library/route";
import { GET as historyGet, PATCH as historyPatch } from "@/app/api/user/history/route";
import { GET as bookmarkGet, POST as bookmarkPost } from "@/app/api/user/bookmark/route";

describe("V40 G07 · Reader Progress, Audio/Dubbing, Vietnamese Search & 4-Role Consistency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("G07.1 preserves page ID + intra-page relative offset across prepended pages, notifies when source changed, and blocks stale tab clobbering", () => {
    const pageA = buildStableMangaPageAnchorId("/api/uploads/studio/u1/chap1_p1.jpg", 0);
    const pageB = buildStableMangaPageAnchorId("/api/uploads/studio/u1/chap1_p2.jpg", 1);
    const prependedCover = buildStableMangaPageAnchorId("/api/uploads/studio/u1/chap1_cover_new.jpg", 0);
    // Even after prepending a cover at index 0 (so chap1_p2 shifts from index 1 -> index 2), its anchor ID stays identical!
    const pageBAfterPrepend = buildStableMangaPageAnchorId("/api/uploads/studio/u1/chap1_p2.jpg", 2);
    expect(pageB).toBe(pageBAfterPrepend);
    expect(pageB).not.toBe(pageA);
    expect(pageB).not.toBe(prependedCover);

    const encoded = formatProgressAnchor(pageB, 0.3756);
    expect(encoded.length).toBeLessThanOrEqual(200);
    expect(parseProgressAnchor(encoded)).toEqual({
      anchorId: pageB,
      offsetRatio: 0.3756,
    });
    expect(parseProgressAnchor("p:14")).toEqual({
      anchorId: "p:14",
      offsetRatio: 0,
    });

    const savedSnap: ReadingProgressSnapshot = {
      novelId: "st-1",
      chapterId: "ch-1",
      position: 0.5,
      anchor: encoded,
      audioMs: 18_400,
      contentVersion: 2,
      progressVersion: 4,
      voiceId: "kokoro:ngoc_huyen",
      updatedAt: "2026-12-24T10:00:00.000Z",
    };

    // 1) Prepended page added (contentVersion bumped 2 -> 3), pageB still exists -> restores exact pageB + 0.3756 offset AND reports source_changed notice!
    const restoredAfterPrepend = resolveRestoreTargetWithNotice({
      server: savedSnap,
      currentContentVersion: 3,
      validAnchors: [prependedCover, pageA, pageBAfterPrepend],
      currentVoiceId: "kokoro:ngoc_huyen",
    });
    expect(restoredAfterPrepend).toEqual({
      anchor: encoded,
      anchorId: pageB,
      anchorOffset: 0.3756,
      position: 0.5,
      audioMs: 0,
      source: "server",
      noticeReason: "source_changed",
    });

    // 2) Saved page removed completely -> falls back to nearest relative scroll position AND reports anchor_missing notice
    const restoredMissingAnchor = resolveRestoreTargetWithNotice({
      server: savedSnap,
      currentContentVersion: 2,
      validAnchors: [prependedCover, pageA],
      currentVoiceId: "kokoro:ngoc_huyen",
    });
    expect(restoredMissingAnchor.anchorId).toBeNull();
    expect(restoredMissingAnchor.position).toBe(0.5);
    expect(restoredMissingAnchor.noticeReason).toBe("anchor_missing");

    // 3) Unchanged content & anchor present -> 0 notice
    const restoredExact = resolveRestoreTargetWithNotice({
      server: savedSnap,
      currentContentVersion: 2,
      validAnchors: [pageA, pageB],
      currentVoiceId: "kokoro:ngoc_huyen",
    });
    expect(restoredExact.anchorId).toBe(pageB);
    expect(restoredExact.anchorOffset).toBe(0.3756);
    expect(restoredExact.audioMs).toBe(18_400);
    expect(restoredExact.noticeReason).toBeNull();

    // 4) Out-of-order stale tab guard: idle Tab A (last scrolled at 10:00) receives 409 from Device B (updated 10:05) -> must NOT adopt v5 to overwrite on tab close!
    const serverLatestMs = Date.parse("2026-12-24T10:05:00.000Z");
    expect(
      canTabAdvanceAfterConflict({
        lastUserInteractionMs: Date.parse("2026-12-24T10:00:00.000Z"),
        serverLatestUpdatedAt: "2026-12-24T10:05:00.000Z",
      })
    ).toBe(false);
    // Once user actively scrolls in Tab A at 10:06 (> 10:05), Tab A may advance
    expect(
      canTabAdvanceAfterConflict({
        lastUserInteractionMs: serverLatestMs + 60_000,
        serverLatestUpdatedAt: "2026-12-24T10:05:00.000Z",
      })
    ).toBe(true);
  });

  it("G07.2 normalizes Vietnamese dates/times/numbers for TTS without altering names, prevents dual streams, and never marks failed segments as heard", () => {
    const raw =
      "Đêm 24/12/2026 lúc 00:17, Lục Trầm cùng Bạch Linh Nhi vượt 13.500 bậc đá ở Chương 1,5 với 95% kiếm khí.";
    const spoken = normalizeTextForVietnameseSpeech(raw);
    expect(spoken).toContain("Lục Trầm");
    expect(spoken).toContain("Bạch Linh Nhi");
    expect(spoken).toContain("ngày 24 tháng 12 năm 2026");
    expect(spoken).toContain("0 giờ 17 phút");
    expect(spoken).toContain("13500");
    expect(spoken).toContain("1 phẩy 5");
    expect(spoken).toContain("95 phần trăm");

    // Failed segment must NEVER be marked as heard
    let ledger = createDubbingPlaybackLedger();
    ledger = markDubbingSegmentHeard(ledger, "line-1");
    ledger = markDubbingSegmentFailed(ledger, "line-2", "Không kết nối được dịch vụ giọng đọc (:8001).");
    expect(ledger.heardIds.has("line-1")).toBe(true);
    expect(ledger.heardIds.has("line-2")).toBe(false);
    expect(ledger.failedIds.has("line-2")).toBe(true);

    // Even if an error occurs after partial attempt, failed segment stays out of heardIds until a clean completion
    ledger = markDubbingSegmentHeard(ledger, "line-2");
    expect(ledger.heardIds.has("line-2")).toBe(true);
    expect(ledger.failedIds.has("line-2")).toBe(false);

    // Exclusive single-stream arbitration across Global AudioPlayer and StudioDubbingPlayer
    const target = new EventTarget();
    const stopped: string[] = [];
    const unsubA = subscribeExclusiveAudioStream("global-audio-1", () => stopped.push("global-audio-1"), target);
    const unsubB = subscribeExclusiveAudioStream("dubbing-player-1", () => stopped.push("dubbing-player-1"), target);

    claimExclusiveAudioStream("global-audio-1", target);
    expect(stopped).toEqual(["dubbing-player-1"]);

    claimExclusiveAudioStream("dubbing-player-1", target);
    expect(stopped).toEqual(["dubbing-player-1", "global-audio-1"]);

    unsubA();
    unsubB();
  });

  it("G07.3 matches accented, unaccented, and NFD combining-mark Vietnamese queries, handles duplicate titles deterministically, and paginates approved works only", () => {
    const precomposed = "Tàn Kiếm Vấn Đạo — Chương Đêm Đỏ";
    const decomposedNfd = precomposed.normalize("NFD");
    const unaccented = "tan kiem van dao - chuong dem do";
    expect(foldVietnameseText(precomposed)).toBe(foldVietnameseText(decomposedNfd));
    expect(foldVietnameseText(precomposed)).toContain("tan kiem van dao");
    expect(foldVietnameseText(unaccented)).toContain("tan kiem van dao");

    const catalog = [
      {
        id: "story-b",
        title: "Tàn Kiếm Vấn Đạo",
        author: "Tác Giả B",
        category: "Kiếm hiệp, Huyền huyễn",
        status: 0,
        views: 200,
        rating: 4.5,
        isApproved: true,
        createdAt: "2026-12-20T00:00:00.000Z",
      },
      {
        id: "story-a",
        title: "Tàn Kiếm Vấn Đạo",
        author: "Tác Giả A",
        category: "Kiếm hiệp, Tiên hiệp",
        status: 1,
        views: 200,
        rating: 4.5,
        isApproved: true,
        createdAt: "2026-12-20T00:00:00.000Z",
      },
      {
        id: "story-hidden",
        title: "Tàn Kiếm Vấn Đạo Bản Ẩn",
        author: "Tác Giả C",
        category: "Kiếm hiệp",
        status: 0,
        views: 9999,
        rating: 5.0,
        isApproved: false,
        createdAt: "2026-12-24T00:00:00.000Z",
      },
      {
        id: "story-other",
        title: "Phá Vây Hủy Diệt",
        originalTitle: "Breakout Protocol",
        author: "Kael Studio",
        category: "Hành động, Cyberpunk",
        status: 0,
        views: 500,
        rating: 4.8,
        isApproved: true,
        createdAt: "2026-12-21T00:00:00.000Z",
      },
    ];

    // Unaccented query matches both duplicate-titled approved stories and NEVER leaks story-hidden
    const page1 = searchAndPaginateStories(catalog, {
      query: "tan kiem",
      page: 1,
      pageSize: 1,
      sort: "views",
    });
    const page2 = searchAndPaginateStories(catalog, {
      query: "Ta\u0300n Kie\u0302\u0301m", // NFD combining marks
      page: 2,
      pageSize: 1,
      sort: "views",
    });
    expect(page1.totalItems).toBe(2);
    expect(page1.totalPages).toBe(2);
    expect(page1.items.map((s) => s.id)).toEqual(["story-a"]);
    expect(page2.items.map((s) => s.id)).toEqual(["story-b"]);

    // Genre filter (unaccented slug or accented name) + status filter
    const completedSword = searchAndPaginateStories(catalog, {
      category: "tien-hiep",
      status: 1,
    });
    expect(completedSword.items.map((s) => s.id)).toEqual(["story-a"]);
  });

  it("G07.3 & G07.4 keeps hidden/unapproved stories invisible across search, comments, bookmarks, library, and history without deleting history rows", async () => {
    mockSession.mockResolvedValue({ user: { id: "reader-1", role: 0 } });

    // 1) GET /api/search with unaccented query + withMeta=1
    mockStoryFindMany.mockResolvedValueOnce([
      {
        id: "st-pub",
        title: "Chuyến Tàu Lúc 0 Giờ 17",
        originalTitle: null,
        author: "An & Minh",
        coverImage: "/covers/default.png",
        type: 1,
        category: "Trinh thám, Kỳ ảo",
        rating: 4.9,
        views: 120,
        status: 0,
        isApproved: true,
        createdAt: new Date("2026-12-24T00:00:00.000Z"),
      },
    ]);
    const sRes = await searchGet(
      new Request("http://localhost:3000/api/search?q=chuyen%20tau%20luc%200%20gio&withMeta=1&page=1&pageSize=10")
    );
    expect(sRes.status).toBe(200);
    const sJson = await sRes.json();
    expect(sJson.totalItems).toBe(1);
    expect(sJson.items[0].id).toBe("st-pub");

    // 2) GET /api/user/comment on hidden story returns 404 for non-admin
    mockStoryFindUnique.mockResolvedValueOnce({ id: "st-hidden", isApproved: false });
    const cRes = await commentGet(
      new Request("http://localhost:3000/api/user/comment?storyId=st-hidden")
    );
    expect(cRes.status).toBe(404);
    expect(mockCommentFindMany).not.toHaveBeenCalled();

    // 3) POST /api/user/bookmark refuses creating new bookmark on hidden story (404)
    mockBookmarkDeleteMany.mockResolvedValueOnce({ count: 0 });
    mockStoryFindUnique.mockResolvedValueOnce({ id: "st-hidden", isApproved: false });
    const bPostRes = await bookmarkPost(
      new Request("http://localhost:3000/api/user/bookmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId: "st-hidden" }),
      })
    );
    expect(bPostRes.status).toBe(404);
    expect(mockBookmarkCreate).not.toHaveBeenCalled();

    // 4) GET /api/user/bookmark?novelId=st-hidden filters by approved story
    mockBookmarkFindFirst.mockResolvedValueOnce(null);
    const bGetRes = await bookmarkGet(
      new Request("http://localhost:3000/api/user/bookmark?novelId=st-hidden")
    );
    expect((await bGetRes.json()).bookmarked).toBe(false);
    expect(mockBookmarkFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "reader-1",
          storyId: "st-hidden",
          story: { isApproved: true },
        }),
      })
    );

    // 5) GET /api/user/library filters both bookmarks and history to approved stories ONLY and never deletes history
    mockBookmarkFindMany.mockResolvedValueOnce([]);
    mockHistoryFindMany.mockResolvedValueOnce([]);
    const libRes = await libraryGet(new Request("http://localhost:3000/api/user/library"));
    expect(libRes.status).toBe(200);
    expect(mockBookmarkFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "reader-1", story: { isApproved: true } }),
      })
    );
    expect(mockHistoryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "reader-1", story: { isApproved: true } }),
      })
    );
    expect(mockHistoryDeleteMany).not.toHaveBeenCalled();

    // 6) GET /api/user/history & PATCH /api/user/history reject hidden stories for non-admin without deleting row
    mockHistoryFindFirst.mockResolvedValueOnce(null);
    const hGetSingle = await historyGet(
      new Request("http://localhost:3000/api/user/history?novelId=st-hidden")
    );
    expect((await hGetSingle.json()).progress).toBeNull();

    mockChapterFindFirst.mockResolvedValueOnce(null);
    const hPatchHidden = await historyPatch(
      new Request("http://localhost:3000/api/user/history", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          novelId: "st-hidden",
          chapterId: "ch-hidden",
          position: 0.4,
          expectedVersion: 0,
        }),
      })
    );
    expect(hPatchHidden.status).toBe(404);
    expect(mockHistoryDeleteMany).not.toHaveBeenCalled();
  });

  it("G07.4 validates safe login callbackUrl return targets without open-redirect or login loops", () => {
    expect(resolveSafeAuthCallbackUrl("/read/novel-1/ch-2?lang=vi", "http://127.0.0.1:3098")).toBe(
      "/read/novel-1/ch-2?lang=vi"
    );
    expect(
      resolveSafeAuthCallbackUrl("http://127.0.0.1:3098/create?mode=comic", "http://127.0.0.1:3098")
    ).toBe("/create?mode=comic");
    expect(resolveSafeAuthCallbackUrl("https://evil.example/phish", "http://127.0.0.1:3098")).toBe("/");
    expect(resolveSafeAuthCallbackUrl("//evil.example/phish", "http://127.0.0.1:3098")).toBe("/");
    expect(resolveSafeAuthCallbackUrl("/login?callbackUrl=/create", "http://127.0.0.1:3098")).toBe("/");
  });
});
