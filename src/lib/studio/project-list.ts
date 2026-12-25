import type {
  StudioProjectDTO,
  ProjectSummary,
  ImageGenCapabilitiesDTO,
  StudioComicChapterDTO,
  StudioComicPageDTO,
  StudioCharacterDTO,
} from "@/components/studio/types";

export type VersionedStudioPage = StudioComicPageDTO & { pageVersion: string };

export interface ChapterPagesDeltaResponse {
  success: true;
  projectTitle: string;
  chapter: StudioComicChapterDTO;
  chapterVersion: string;
  pageOrder: string[];
  pages: VersionedStudioPage[];
  characters: StudioCharacterDTO[];
}

export async function projectDetail(id:string, signal?:AbortSignal):Promise<StudioProjectDTO> {
  const res=await fetch("/api/studio/projects/"+encodeURIComponent(id),{signal,cache:"no-store"});
  if (!res.ok) throw new Error("Không tải được tác phẩm.");
  return (await res.json()).project;
}

export async function summaryPage(query:URLSearchParams,signal?:AbortSignal):Promise<{
  projects:ProjectSummary[]; counts:Record<string,number>; capabilities?:ImageGenCapabilitiesDTO;
  pagination:{page:number; pageSize:number; totalItems:number; totalPages:number};
}> {
  const res=await fetch("/api/studio/projects?view=summary&"+query,{signal,cache:"no-store"});
  if (!res.ok) throw new Error("Không tải được danh sách tác phẩm.");
  return res.json();
}

// Project pickers need every title, never another project's script or page contents.
export async function projectPicker(signal?:AbortSignal, capabilities=false) {
  const first=await summaryPage(new URLSearchParams({pageSize:"50",capabilities:capabilities?"1":"0"}),signal);
  const entries=new Map(first.projects.map(p=>[p.id,p]));
  for(let page=2;page<=first.pagination.totalPages;page++){
    const next=await summaryPage(new URLSearchParams({pageSize:"50",page:String(page)}),signal);
    for(const item of next.projects) entries.set(item.id,item);
  }
  return {projects:[...entries.values()],capabilities:first.capabilities};
}

export function mergeChapterPagesDelta(
  existing: VersionedStudioPage[],
  delta: Pick<ChapterPagesDeltaResponse, "pageOrder" | "pages">
): VersionedStudioPage[] {
  const byId = new Map<string, VersionedStudioPage>(existing.map((p) => [p.id, p]));
  for (const changed of delta.pages) {
    byId.set(changed.id, changed);
  }
  return delta.pageOrder
    .map((id) => byId.get(id))
    .filter((p): p is VersionedStudioPage => Boolean(p));
}

export async function fetchChapterPagesDelta(
  projectId: string,
  chapterId: string,
  existingPages: VersionedStudioPage[] = [],
  signal?: AbortSignal
): Promise<ChapterPagesDeltaResponse & { mergedPages: VersionedStudioPage[] }> {
  const params = new URLSearchParams({ chapterId });
  if (existingPages.length > 0 && existingPages.length <= 60) {
    const versions = existingPages
      .filter((p) => p.pageVersion)
      .map((p) => `${p.id}:${p.pageVersion}`)
      .join(",");
    if (versions) params.set("versions", versions);
  }
  const res = await fetch(
    `/api/studio/projects/${encodeURIComponent(projectId)}/chapters?${params.toString()}`,
    { signal, cache: "no-store" }
  );
  if (!res.ok) throw new Error("Không tải được trang của Chap.");
  const data = (await res.json()) as ChapterPagesDeltaResponse;
  return {
    ...data,
    mergedPages: mergeChapterPagesDelta(existingPages, data),
  };
}
