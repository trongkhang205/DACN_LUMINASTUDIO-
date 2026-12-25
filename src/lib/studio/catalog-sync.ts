import type { Prisma } from "@prisma/client";

type Page = { composedImageUrl: string | null };
type Comic = {
  id: string; title: string; status: string; chapterNumber: number;
  publishedChapterId: string | null; pages: Page[];
};
export type CatalogSnapshot = {
  project: { title: string; comicChapters: Comic[]; pages: Page[] };
  existing: { id: string; chapterNumber: number }[];
};
type Group = {
  studioChapterId: string | null; publishedChapterId: string | null;
  title: string; images: string[];
};
export type CatalogPlan = { groups: Group[]; temporary: { id: string; chapterNumber: number }[] };

export class CatalogConflict extends Error {
  constructor(message = "Liên kết Chap với Kho Chính không rõ ràng. Hãy kiểm tra trước khi đồng bộ lại.") {
    super(message);
  }
  response() {
    return Response.json({ success: false, code: "CATALOG_MAPPING_CONFLICT", message: this.message }, { status: 409 });
  }
}

export async function lockProject(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM StudioProject WITH (UPDLOCK,HOLDLOCK) WHERE id = ${id}`;
}

function completeImages(pages: Page[]) {
  const urls = pages.map(p => p.composedImageUrl).filter((url): url is string => !!url?.trim());
  return urls.length === pages.length ? urls : [];
}

// Existing IDs must come exclusively from this project's Story. Never infer links by position.
export function planCatalogSync({project, existing}: CatalogSnapshot): CatalogPlan {
  const unclaimed = new Set(existing.map(c => c.id));
  const groups: Group[] = [];
  if (!project.comicChapters.length) {
    // Pre-chapter projects have exactly one implicit chapter, with no Studio ID.
    if (existing.length > 1 || (existing.length && existing[0].chapterNumber !== 1)) throw new CatalogConflict();
    const images = completeImages(project.pages);
    if (images.length) groups.push({studioChapterId:null, publishedChapterId:existing[0]?.id ?? null,
      title:"Chương 1: " + project.title, images});
    return {groups, temporary:[]};
  }
  for (const c of [...project.comicChapters].sort((a,b) => a.chapterNumber-b.chapterNumber)) {
    const images = completeImages(c.pages);
    if (!["COMPLETED","PUBLISHED"].includes(c.status) || !images.length) {
      if (c.publishedChapterId) throw new CatalogConflict("Chap đã đăng chưa hoàn tất hoặc thiếu ảnh. Bản công khai được giữ nguyên.");
      continue;
    }
    if (c.publishedChapterId !== null && !unclaimed.delete(c.publishedChapterId)) throw new CatalogConflict();
    groups.push({studioChapterId:c.id, publishedChapterId:c.publishedChapterId, title:c.title, images});
  }
  if (unclaimed.size) throw new CatalogConflict();
  // Vacate changing slots before assigning 1..N under UNIQUE(storyId, chapterNumber).
  const positions = new Map(groups.map((g,i) => [g.publishedChapterId,i+1]));
  const occupied = new Set(existing.map(c=>c.chapterNumber));
  let slot = 0;
  const temporary = existing.filter(c=>positions.get(c.id)!==c.chapterNumber).map(c=>{
    while (occupied.has(slot)) slot--;
    return {id:c.id, chapterNumber:slot--};
  });
  return {groups, temporary};
}
