import { expect, it, vi } from "vitest";
import * as like from "@/app/api/user/like/route";
import * as rating from "@/app/api/user/rating/route";

const write = vi.hoisted(() => vi.fn(async () => ({ count: 1 })));
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "reader" } }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  story: { findUnique: async ({where}: {where: {isApproved?: boolean}}) =>
    where.isApproved ? null : { id: "hidden", isApproved: false, rating: 5, ratingCount: 1 } },
  like: { deleteMany: write, findFirst: async ({where}: {where: {story?: {isApproved: boolean}}}) =>
    where.story?.isApproved ? null : { id: "previous" } },
  storyRating: { findUnique: async () => ({ rating: 5 }) },
  $transaction: write,
} }));

it.each([like, rating])("rejects interactions before changing existing data on a hidden story", async api => {
  const response = await api.POST(new Request("http://localhost", {
    method: "POST", body: JSON.stringify({ novelId: "hidden", rating: 3 }),
  }));
  expect(response.status).toBe(404);
  expect(write).not.toHaveBeenCalled();
});

it("hides existing likes and ratings when the story is withdrawn", async () => {
  const req = new Request("http://localhost?novelId=hidden");
  expect(await (await like.GET(req)).json()).toEqual({ liked: false });
  expect((await rating.GET(req)).status).toBe(404);
});
