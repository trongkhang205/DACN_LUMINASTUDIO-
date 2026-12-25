import {createHash} from "node:crypto";
import type {Prisma, PrismaClient} from "@prisma/client";
import {z} from "zod";
import {isPrivateIp} from "./url-security";

type CrawlRun = {storyId: string; jobId: string; runKey: string};
type ChapterPayload = {images: readonly string[]} | {text: string};

// Validate synchronously. Never wait for network requests inside a SQL transaction.
const imageList = z.array(z.string().trim().url().refine(value => {
  if (!/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, "");
    return !url.username && !url.password && !/(^|\.)localhost$/i.test(host) && !isPrivateIp(host);
  } catch { return false; }
})).min(1).refine(urls => new Set(urls).size === urls.length);

export function validatedImages(urls: readonly string[]) {
  const result = imageList.safeParse(urls);
  if (!result.success) throw new Error("Danh sách ảnh trống, trùng hoặc không hợp lệ");
  return result.data;
}

export async function replaceChapterImages(tx: Prisma.TransactionClient, chapterId: string, orderedUrls: readonly string[]) {
  const data = validatedImages(orderedUrls).map((url,order) => ({chapterId,url,order}));
  await tx.chapterImage.deleteMany({where:{chapterId}});
  const result = await tx.chapterImage.createMany({data});
  if (result.count !== data.length) throw new Error("Chưa lưu đủ ảnh chương");
}

export function crawlRunKey(storyId: string, manga: boolean, chapters: readonly {url:string;title:string}[], rebuild = false) {
  return createHash("sha256").update(JSON.stringify([storyId, manga, rebuild, chapters.map(c => [c.url,c.title])])).digest("hex");
}

// One current receipt per chapter. Only an unfinished rebuild of the same ordered list may reuse it.
export async function completedCrawlChapters(db: PrismaClient, run: CrawlRun, manga: boolean, rebuild: boolean) {
  const rows = await db.$queryRaw<{chapterNumber:number}[]>`
    SELECT c.chapterNumber FROM dbo.Chapter c
    LEFT JOIN dbo.CrawlChapterCommit m ON m.chapterId=c.id
    WHERE c.storyId=${run.storyId}
      AND (${rebuild ? 1 : 0}=0 OR (m.runKey=${run.runKey} AND m.finished=0))
      AND ((${manga ? 1 : 0}=1 AND EXISTS(SELECT 1 FROM dbo.ChapterImage i WHERE i.chapterId=c.id))
        OR (${manga ? 1 : 0}=0 AND LEN(LTRIM(RTRIM(c.contentOriginal))) >= CASE WHEN m.chapterId IS NULL THEN 40 ELSE 30 END))`;
  return new Set(rows.map(r=>r.chapterNumber));
}

export async function finishCrawl(db: PrismaClient, runKey: string) {
  await db.$executeRaw`UPDATE dbo.CrawlChapterCommit SET finished=1 WHERE runKey=${runKey} AND finished=0`;
}

export async function commitCrawlChapter(db: PrismaClient, run: CrawlRun, chapterNumber: number, title: string, payload: ChapterPayload) {
  const images = "images" in payload ? validatedImages(payload.images) : null;
  const text = "text" in payload ? payload.text.trim() : "";
  if (!images && text.length < 30) throw new Error("Nội dung chương trống");
  const key = {storyId:run.storyId,chapterNumber};
  return db.$transaction(async tx => {
    const {id} = await tx.chapter.upsert({
      where:{storyId_chapterNumber:key},
      update:images ? {title} : {title,contentOriginal:text},
      create:{...key,title,contentOriginal:text},
      select:{id:true},
    });
    if (images) await replaceChapterImages(tx,id,images);
    await tx.$executeRaw`
      DELETE FROM dbo.CrawlChapterCommit WHERE chapterId=${id};
      INSERT INTO dbo.CrawlChapterCommit(chapterId,jobId,runKey) VALUES (${id},${run.jobId},${run.runKey});`;
    return id;
  });
}

// Scope the cross-chapter banner pass to successful imports in this batch, keeping at least one page.
export async function filterChapterBanners(db: PrismaClient, chapterIds: readonly string[], banners: Set<string>) {
  let deleted = 0;
  if (!banners.size) return deleted;
  for (const chapterId of new Set(chapterIds)) {
    deleted += await db.$transaction(async tx => {
      const rows = await tx.chapterImage.findMany({where:{chapterId},select:{id:true,url:true}});
      const ids = rows.filter(row=>banners.has(row.url)).map(row=>row.id);
      if (!ids.length || ids.length === rows.length) return 0;
      return (await tx.chapterImage.deleteMany({where:{chapterId,id:{in:ids}}})).count;
    }, {isolationLevel:"Serializable"});
  }
  return deleted;
}
