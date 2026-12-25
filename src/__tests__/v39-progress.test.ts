import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  buildLocalProgressKey,
  loadOfflineProgress,
  resolveRestoreTarget,
  saveOfflineProgress,
  shouldFlushProgress,
  type ReadingProgressSnapshot,
} from "@/lib/reading-progress";

const mockSession = vi.fn();
const mockChapterFindFirst = vi.fn();
const mockHistoryFindUnique = vi.fn();
const mockHistoryCreate = vi.fn();
const mockHistoryUpdateMany = vi.fn();
const mockStoryUpdate = vi.fn();

vi.mock("next-auth", () => ({ getServerSession: () => mockSession() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    chapter: { findFirst: (...a: unknown[]) => mockChapterFindFirst(...a) },
    readingHistory: {
      findUnique: (...a: unknown[]) => mockHistoryFindUnique(...a),
      create: (...a: unknown[]) => mockHistoryCreate(...a),
      updateMany: (...a: unknown[]) => mockHistoryUpdateMany(...a),
    },
    story: { update: (...a: unknown[]) => mockStoryUpdate(...a) },
  },
}));

import { PATCH as patchHistory } from "@/app/api/user/history/route";

describe("V39 Gói 08 · Multi-Device Reading & Audio Progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession.mockResolvedValue({ user: { id: "user-a" } });
    mockChapterFindFirst.mockResolvedValue({ id: "ch-1", contentVersion: 2 });
  });

  it("08.1 returns 409 conflict with latest state when stale device writes and never increments story views", async () => {
    const latestRow = {
      id: "h1",
      userId: "user-a",
      storyId: "st-1",
      chapterId: "ch-1",
      scrollPosition: 0.65,
      progressAnchor: "p:18",
      audioPositionMs: 42_000,
      contentVersion: 2,
      progressVersion: 3,
    };
    mockHistoryFindUnique.mockResolvedValueOnce(latestRow);

    const staleReq = new Request("http://localhost:3000/api/user/history", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        novelId: "st-1",
        chapterId: "ch-1",
        position: 0.2,
        anchor: "p:5",
        audioMs: 10_000,
        expectedVersion: 1,
      }),
    });
    const staleRes = await patchHistory(staleReq);
    expect(staleRes.status).toBe(409);
    const staleJson = await staleRes.json();
    expect(staleJson).toMatchObject({
      success: false,
      code: "PROGRESS_VERSION_CONFLICT",
      latest: { progressVersion: 3, scrollPosition: 0.65 },
    });
    expect(mockStoryUpdate).not.toHaveBeenCalled();

    // Matching version succeeds and bumps progressVersion without touching story views
    mockHistoryFindUnique
      .mockResolvedValueOnce(latestRow)
      .mockResolvedValueOnce({ ...latestRow, scrollPosition: 0.82, progressVersion: 4 });
    mockHistoryUpdateMany.mockResolvedValueOnce({ count: 1 });

    const okReq = new Request("http://localhost:3000/api/user/history", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        novelId: "st-1",
        chapterId: "ch-1",
        position: 0.82,
        anchor: "p:24",
        audioMs: 55_000,
        expectedVersion: 3,
      }),
    });
    const okRes = await patchHistory(okReq);
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.progress.progressVersion).toBe(4);
    expect(mockStoryUpdate).not.toHaveBeenCalled();
  });

  it("08.2 isolates offline progress per user, throttles to 10s, and only restores audio when contentVersion & voice match", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    const snap: ReadingProgressSnapshot = {
      novelId: "st-1",
      chapterId: "ch-1",
      position: 0.54,
      anchor: "p:14",
      audioMs: 31_200,
      contentVersion: 2,
      progressVersion: 3,
      voiceId: "kokoro_female_1",
      updatedAt: "2026-12-23T10:00:00.000Z",
    };

    saveOfflineProgress(storage, "user-a", snap);
    expect(buildLocalProgressKey("user-a", "st-1", "ch-1")).not.toBe(
      buildLocalProgressKey("user-b", "st-1", "ch-1")
    );
    expect(loadOfflineProgress(storage, "user-b", "st-1", "ch-1")).toBeNull();
    expect(loadOfflineProgress(storage, "user-a", "st-1", "ch-1")?.anchor).toBe("p:14");

    // Source unchanged + same voice -> restores anchor + audioMs
    expect(
      resolveRestoreTarget({
        server: snap,
        currentContentVersion: 2,
        validAnchors: ["p:14", "p:15"],
        currentVoiceId: "kokoro_female_1",
      })
    ).toEqual({ anchor: "p:14", position: 0.54, audioMs: 31_200, source: "server" });

    // Source changed (v3) & anchor still valid -> keeps anchor, resets audioMs to 0
    expect(
      resolveRestoreTarget({
        server: snap,
        currentContentVersion: 3,
        validAnchors: ["p:14", "p:15"],
        currentVoiceId: "kokoro_female_1",
      })
    ).toEqual({ anchor: "p:14", position: 0.54, audioMs: 0, source: "server" });

    // Voice changed -> resets audioMs to 0
    expect(
      resolveRestoreTarget({
        server: snap,
        currentContentVersion: 2,
        validAnchors: ["p:14"],
        currentVoiceId: "kokoro_male_1",
      })
    ).toEqual({ anchor: "p:14", position: 0.54, audioMs: 0, source: "server" });

    // Throttle 10s
    expect(shouldFlushProgress(1000, 5000, 10_000, false)).toBe(false);
    expect(shouldFlushProgress(1000, 11_000, 10_000, false)).toBe(true);
    expect(shouldFlushProgress(1000, 1200, 10_000, true)).toBe(true);
  });
});
