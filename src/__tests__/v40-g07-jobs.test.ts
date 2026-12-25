import { expect, it, vi } from "vitest";
import { GET } from "@/app/api/admin/manga-jobs/route";

vi.mock("@/lib/auth-utils", () => ({ adminGuard: async () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    mangaTranslationJob: {
      updateMany: async () => ({ count: 0 }),
      findMany: async () => [
        { chapterId: "gone", status: "FAILED", donePages: 1 },
        { chapterId: "live", status: "COMPLETED", donePages: 2 },
        { chapterId: "orphan", status: "FAILED", donePages: 0 },
      ],
    },
    chapter: { findMany: async () => [{ id: "live", storyId: "book" }, { id: "orphan", storyId: "deleted" }] },
    story: { findMany: async () => [{ id: "book", title: "QA" }] },
    aITranslationLog: { findMany: async () => [] },
  },
}));

it("retains job order and totals when a chapter or story is missing", async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    jobs: [
      { chapterId: "gone", chapter: null },
      { chapterId: "live", chapter: { story: { title: "QA" } } },
      { chapterId: "orphan", chapter: { story: null } },
    ],
    stats: { totalJobs: 3, totalPagesTranslated: 3, completedJobs: 1 },
  });
});
