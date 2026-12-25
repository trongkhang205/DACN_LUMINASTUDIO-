import type { Prisma } from "@prisma/client";
import { lockProject } from "./catalog-sync";
import { pendingStatuses } from "./chapter-execution";

export class ChapterTargetError extends Error {
  constructor(message = "Đích lưu đã thay đổi. Hãy chọn lại Chap rồi lưu bản nháp.") {
    super(message);
  }
  response() {
    return Response.json({ success:false, code:"CHAPTER_TARGET_CONFLICT", message:this.message }, {status:409});
  }
}

type Target = {id:string; chapterNumber:number; status:string; publishedChapterId:string|null};
type Input = {expectedUpdatedAt?:string|null; userId:string; projectId?:string|null; pageId?:string|null; chapterId?:string|null; chapterNumber?:number};

export function chooseTarget(chapters:Target[], id?:string|null, number?:number) {
  if (!chapters.length && id == null) return null;
  const matches = chapters.filter(ch => id != null ? ch.id === id : ch.chapterNumber === number);
  if (matches.length !== 1) throw new ChapterTargetError();
  const chapter = matches[0];
  if (chapter.publishedChapterId || chapter.status === "PUBLISHED") {
    throw new ChapterTargetError("Chap đã phát hành. Hãy chọn Chap nháp để chỉnh sửa.");
  }
  if (chapter.status === "RENDERING") throw new ChapterTargetError("Chap đang được vẽ.");
  return chapter;
}

export async function guardProjectWrite(tx:Prisma.TransactionClient,projectId:string,userId:string) {
  await lockProject(tx,projectId);
  const project = await tx.studioProject.findFirst({where:{id:projectId,userId},select:{id:true}});
  if (!project) throw new ChapterTargetError();
  const active = await tx.studioRenderJob.findFirst({
    where:{projectId,jobType:"chapter_production",status:{in:pendingStatuses}},select:{id:true}
  });
  if (active) throw new ChapterTargetError("Dự án có đợt sản xuất chưa kết thúc. Hãy hoàn tất hoặc hủy đợt trước khi sửa.");
}

// Run inside the same transaction as the mutation, after image preparation.
export async function resolveChapterTarget(tx:Prisma.TransactionClient,input:Input) {
  const {userId,pageId,chapterId,chapterNumber}=input;
  const projectId=input.projectId ?? (pageId ? (await tx.studioComicPage.findFirst({
    where:{id:pageId,userId},select:{projectId:true}
  }))?.projectId : undefined);
  if (!projectId) throw new ChapterTargetError();
  await guardProjectWrite(tx,projectId,userId);
  const page = pageId != null ? await tx.studioComicPage.findFirst({
    where:{id:pageId,projectId,userId},select:{chapterId:true,updatedAt:true}
  }) : null;
  if (pageId != null && (!page || (chapterId != null && chapterId !== page.chapterId))) {
    throw new ChapterTargetError();
  }
  if (page && input.expectedUpdatedAt != null && +page.updatedAt !== Date.parse(input.expectedUpdatedAt)) {
    throw new ChapterTargetError("Trang đã được sửa ở nơi khác. Hãy tải lại và so sánh bản nháp trước khi lưu.");
  }
  if (page && !page.chapterId) return null;
  const chapters=await tx.studioComicChapter.findMany({
    where:{projectId,userId},select:{id:true,chapterNumber:true,publishedChapterId:true,status:true}
  });
  return chooseTarget(chapters,page?.chapterId ?? chapterId,chapterNumber);
}
