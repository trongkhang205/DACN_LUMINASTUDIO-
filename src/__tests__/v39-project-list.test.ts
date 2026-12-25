import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { mergeChapterPagesDelta, type VersionedStudioPage } from "@/lib/studio/project-list";
import {
  buildBeatDraftKey,
  computeBeatInputHash,
  loadBeatDraft,
  resolveDraftApprovalState,
  saveBeatDraft,
  type BeatDraftRecord,
} from "@/lib/studio/beat-draft-store";

const mockSession = vi.fn();
const mockFindMany = vi.fn();
const mockGroupBy = vi.fn();
const mockFindUnique = vi.fn();
const mockFindChapter = vi.fn();

vi.mock("next-auth", () => ({
  getServerSession: () => mockSession(),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/studio/image-gen", () => ({
  getImageGenCapabilities: vi.fn().mockResolvedValue({ localComicRenderer: true }),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    studioProject: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      groupBy: (...a: unknown[]) => mockGroupBy(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
    },
    studioComicChapter: {
      findFirst: (...a: unknown[]) => mockFindChapter(...a),
    },
  },
}));

import { GET as getProjects } from "@/app/api/studio/projects/route";
import { GET as getChapters } from "@/app/api/studio/projects/[id]/chapters/route";

describe("V39 Gói 06 · Project Summary, Chapter Delta & Beat Draft Store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("06.1 returns paginated summary without panelsJson and rejects pageSize > 50", async () => {
    mockFindMany.mockResolvedValueOnce([
      {
        id: "p2",
        title: "Bộ 2",
        coverUrl: null,
        workType: "COMIC_ORIGINAL",
        artStyle: "manhwa_color",
        isPublic: false,
        views: 0,
        updatedAt: new Date("2026-12-23T10:00:00Z"),
        publishedStoryId: null,
        sourceStoryId: null,
        sourceStory: null,
        _count: { pages: 4, comicChapters: 1, novelChapters: 0, characters: 2 },
        pages: [{ composedImageUrl: "/uploads/p2.jpg" }],
        characters: [],
        comicChapters: [],
      },
    ]);
    mockGroupBy.mockResolvedValueOnce([{ workType: "COMIC_ORIGINAL", _count: { _all: 25 } }]);

    const res = await getProjects(
      new NextRequest("http://localhost:3000/api/studio/projects?view=summary&page=2&pageSize=20")
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination).toEqual({ page: 2, pageSize: 20, totalItems: 25, totalPages: 2 });
    expect(body.projects[0]).toMatchObject({
      id: "p2",
      coverUrl: "/uploads/p2.jpg",
      rendered: true,
      linked: false,
    });
    expect("panelsJson" in body.projects[0]).toBe(false);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 20,
        skip: 20,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      })
    );

    const bad = await getProjects(
      new NextRequest("http://localhost:3000/api/studio/projects?view=summary&page=1&pageSize=51")
    );
    expect(bad.status).toBe(400);
    const badJson = await bad.json();
    expect(badJson).toMatchObject({ success: false, code: "INVALID_PAGINATION" });
  });

  it("06.2 returns only changed/new pages for a chapter and detects upgraded pages without count increase", async () => {
    mockFindUnique.mockResolvedValue({
      id: "proj-1",
      userId: "user-1",
      isPublic: false,
      title: "Dư Âm Lò Rèn",
      characters: [],
    });
    const basePage1 = {
      id: "pg-1",
      projectId: "proj-1",
      chapterId: "ch-1",
      pageNumber: 1,
      title: "Trang 1",
      layoutTemplate: "webtoon_duo_breath",
      panelsJson: JSON.stringify({ panels: [{ imageUrl: "/u/1.jpg" }] }),
      composedImageUrl: "/u/page1.jpg",
      status: "COMPLETED",
      createdAt: new Date("2026-12-23T10:00:00Z"),
    };
    const basePage2 = {
      ...basePage1,
      id: "pg-2",
      pageNumber: 2,
      title: "Trang 2",
      composedImageUrl: "/u/page2_draft.jpg",
    };
    mockFindChapter.mockResolvedValueOnce({
      id: "ch-1",
      projectId: "proj-1",
      title: "Chương 1",
      status: "RENDERING",
      updatedAt: new Date("2026-12-23T10:01:00Z"),
      pages: [basePage1, basePage2],
    });

    const firstRes = await getChapters(
      new NextRequest("http://localhost:3000/api/studio/projects/proj-1/chapters?chapterId=ch-1"),
      { params: Promise.resolve({ id: "proj-1" }) }
    );
    expect(firstRes.status).toBe(200);
    const first = await firstRes.json();
    expect(first.pages).toHaveLength(2);
    expect(first.pageOrder).toEqual(["pg-1", "pg-2"]);

    // Nâng nét trang 2 (không tăng số trang!) -> chỉ trả về đúng trang 2 thay đổi
    mockFindChapter.mockResolvedValueOnce({
      id: "ch-1",
      projectId: "proj-1",
      title: "Chương 1",
      status: "COMPLETED",
      updatedAt: new Date("2026-12-23T10:02:00Z"),
      pages: [basePage1, { ...basePage2, composedImageUrl: "/u/page2_ultra.jpg" }],
    });
    const knownParam = first.pages.map((p: VersionedStudioPage) => `${p.id}:${p.pageVersion}`).join(",");
    const secondRes = await getChapters(
      new NextRequest(
        `http://localhost:3000/api/studio/projects/proj-1/chapters?chapterId=ch-1&versions=${encodeURIComponent(knownParam)}`
      ),
      { params: Promise.resolve({ id: "proj-1" }) }
    );
    const second = await secondRes.json();
    expect(second.pages).toHaveLength(1);
    expect(second.pages[0].id).toBe("pg-2");
    expect(second.pages[0].composedImageUrl).toBe("/u/page2_ultra.jpg");

    const merged = mergeChapterPagesDelta(first.pages, second);
    expect(merged.map((p) => p.composedImageUrl)).toEqual(["/u/page1.jpg", "/u/page2_ultra.jpg"]);

    // Nếu trang 2 bị chuyển sang Chap khác -> pageOrder chỉ còn ["pg-1"], merge loại bỏ pg-2
    const afterMove = mergeChapterPagesDelta(merged, { pageOrder: ["pg-1"], pages: [] });
    expect(afterMove.map((p) => p.id)).toEqual(["pg-1"]);
  });

  it("06.3 isolates beat drafts by user/project/chapter and invalidates approval when idea changes", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };

    const h1 = computeBeatInputHash("Ý tưởng bản 1 về Kael", ["char-a", "char-b"]);
    const h1SameOrderDiff = computeBeatInputHash("  Ý tưởng bản 1   về Kael ", ["char-b", "char-a"]);
    expect(h1).toBe(h1SameOrderDiff);

    const record: BeatDraftRecord = {
      version: 1,
      userId: "u1",
      projectId: "p1",
      chapterId: "c1",
      inputHash: h1,
      ideaSnapshot: "Ý tưởng bản 1 về Kael",
      format: "webtoon_standard",
      pages: 18,
      renderMode: "hybrid_draft_hero",
      sheet: {
        chapterTitleVi: "Chương 1",
        arcTitle: "Hồi 1",
        colorMood: "Xanh đêm",
        totalPlannedPages: 18,
        estimatedPanels: 35,
        scenes: [],
      },
      roster: [],
      approved: true,
      updatedAt: "2026-12-23T10:00:00.000Z",
    };

    saveBeatDraft(storage, record);
    expect(buildBeatDraftKey("u1", "p1", "c1")).not.toBe(buildBeatDraftKey("u2", "p1", "c1"));
    expect(loadBeatDraft(storage, "u2", "p1", "c1")).toBeNull();

    const loaded = loadBeatDraft(storage, "u1", "p1", "c1");
    expect(loaded?.ideaSnapshot).toBe("Ý tưởng bản 1 về Kael");
    expect(resolveDraftApprovalState(loaded, h1)).toEqual({ stale: false, approved: true });

    // Đổi ý tưởng -> phải đánh dấu stale và tuyệt đối không mang cờ approved sang nội dung mới
    const h2 = computeBeatInputHash("Ý tưởng bản 2 đổi cốt truyện hoàn toàn", ["char-a", "char-b"]);
    expect(resolveDraftApprovalState(loaded, h2)).toEqual({ stale: true, approved: false });
  });
});
