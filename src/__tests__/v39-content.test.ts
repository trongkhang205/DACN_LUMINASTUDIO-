import {describe, expect, it, vi} from "vitest";
import type {Prisma, PrismaClient} from "@prisma/client";
import {
  commitCrawlChapter, crawlRunKey, filterChapterBanners, replaceChapterImages,
} from "@/lib/chapter-content";

const pages = ["https://cdn.example.org/2.jpg", "https://cdn.example.org/1.jpg"];
const run = {storyId: "story", jobId: "crawl_test", runKey: "a".repeat(64)};
function fixture() {
  const tx = {
    chapter: {upsert: vi.fn().mockResolvedValue({id: "ch"})},
    chapterImage: {
      deleteMany: vi.fn(), createMany: vi.fn().mockResolvedValue({count: 2}),
      findMany: vi.fn(),
    },
    $executeRaw: vi.fn(),
  };
  const db = {$transaction: vi.fn(callback => callback(tx))};
  return {tx, db, client: db as unknown as PrismaClient, transaction: tx as unknown as Prisma.TransactionClient};
}

describe("G04 nhập chương", () => {
  it.each([[], [""], ["file:///bad"], [pages[0], "   "], ["http://user:pass@example.org/"],
    ["http://127.0.0.1/x"], ["https://localhost/x"], [pages[0], pages[0]], [pages[0], null],
  ].map(urls => ({urls})))("từ chối cả danh sách $urls trước khi ghi", async ({urls}) => {
    const {client, transaction, db, tx} = fixture();
    await expect(commitCrawlChapter(client, run, 1, "I", {images: urls as string[]})).rejects.toThrow();
    await expect(replaceChapterImages(transaction, "ch", urls as string[])).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.chapterImage.deleteMany).not.toHaveBeenCalled();
  });
  it("giữ thứ tự ảnh và ghi mốc sau lần thêm cuối", async () => {
    const {client, tx} = fixture();
    expect(await commitCrawlChapter(client, run, 1, "I", {images: pages})).toBe("ch");
    expect(tx.chapterImage.deleteMany).toHaveBeenCalledWith({where:{chapterId:"ch"}});
    expect(tx.chapterImage.createMany).toHaveBeenCalledWith({data: pages.map((url,order)=>({chapterId:"ch",url,order}))});
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeGreaterThan(tx.chapterImage.createMany.mock.invocationCallOrder[0]);
  });
  it("dừng trước khi ghi mốc nếu thiếu ảnh", async () => {
    const {client, tx} = fixture();
    tx.chapterImage.createMany.mockResolvedValue({count:1});
    await expect(commitCrawlChapter(client, run, 1, "I", {images: pages})).rejects.toThrow();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("chương chữ cũng có mốc, không lưu cookie hay URL vào mốc", async () => {
    const {client, tx} = fixture();
    const input = {...run, customCookie: "secret", url: "https://host/?token=secret"};
    await commitCrawlChapter(client, input, 1, "I", {text:"x".repeat(32)});
    expect(tx.chapterImage.deleteMany).not.toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(JSON.stringify(tx.$executeRaw.mock.calls)).not.toContain("secret");
  });
  it("phân biệt danh sách, loại truyện và thứ tự chương khi tiếp tục", () => {
    const list = pages.map(url=>({url,title:"I"}));
    const key = crawlRunKey("story", true, list);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).toBe(crawlRunKey("story",true,list));
    expect(key).not.toBe(crawlRunKey("story",false,list));
    expect(key).not.toBe(crawlRunKey("story",true,list.reverse()));
  });
  it("không lọc hết ảnh của một chương", async () => {
    const {client, tx} = fixture();
    tx.chapterImage.findMany.mockResolvedValue(pages.map((url,i)=>({id:String(i),url})));
    await filterChapterBanners(client, ["ch"], new Set(pages));
    expect(tx.chapterImage.deleteMany).not.toHaveBeenCalled();
  });
});
