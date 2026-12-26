import type {StudioProjectDTO, StudioComicPageDTO} from "@/components/studio/types";
import type {MangaPageResultData, MangaTranslationJobData} from "@/models/mangaStudio";
import {computeFallbackPanelBounds, mapPanelsToCanvasBubbles, parseStudioPagePayload} from "./page-payload";

export function editorChapters(project:StudioProjectDTO) {
  const chapters = [...(project.comicChapters ?? [])].sort((a,b)=>a.chapterNumber-b.chapterNumber);
  const groups = new Map(chapters.map(c=>[c.id,{
    id:c.id, label:`Chương ${c.chapterNumber} · ${c.title}`, pages:[] as StudioComicPageDTO[]
  }]));
  for(const page of [...project.pages].sort((a,b)=>a.pageNumber-b.pageNumber)){
    if(!page.composedImageUrl || page.projectId!==project.id) continue;
    const id=page.chapterId || "unassigned";
    if(!groups.has(id)) groups.set(id,{id,label:page.chapterId ? "Chương "+(page.chapterNumber??"cũ") : "Trang chưa phân chương",pages:[]});
    groups.get(id)!.pages.push(page);
  }
  return [...groups.values()];
}

export function chapterJob(project:StudioProjectDTO, chapterId:string): MangaTranslationJobData {
  const chapter=editorChapters(project).find(c=>c.id===chapterId);
  if(!chapter?.pages.length) throw new Error("Chương này chưa có trang đã ghép.");
  const id="job_comic_"+project.id;
  return {
    id,chapterId:"comic_studio",storyId:project.sourceStoryId??undefined,studioProjectId:project.id,
    status:"COMPLETED",totalPages:chapter.pages.length,donePages:chapter.pages.length,
    sourceLang:"vi",targetLang:"en",
    pageResults:chapter.pages.map((pg,pageIndex)=>{
      const payload=parseStudioPagePayload(pg.panelsJson);
      const bounds=payload.panelBounds?.length ? payload.panelBounds : computeFallbackPanelBounds(payload.panels.length,pg.layoutTemplate);
      const cleanBg=payload.rawComposedUrl || pg.composedImageUrl!;
      return {
        id:"comic_saved_"+pg.id,jobId:id,pageIndex,studioProjectId:project.id,studioProjectTitle:project.title,
        studioChapterId:pg.chapterId??undefined,studioChapterLabel:chapter.label,studioPageNumber:pg.pageNumber,
        studioPageId:pg.id,studioPageVersion:pg.updatedAt,originalUrl:cleanBg,inpaintedUrl:cleanBg,
        finalUrl:pg.composedImageUrl,hasPreviousSnapshot:Boolean(payload.previousSnapshot),
        bubbles:payload.canvasBubbles ?? mapPanelsToCanvasBubbles(payload.panels,bounds),
        faceBoxes:payload.panels.flatMap((panel,i)=>{
          const r=bounds[i];
          return !r ? [] : (panel.faces??[]).map(f=>({
            x:r.xPct+r.wPct*f.xPct/100,y:r.yPct+r.hPct*f.yPct/100,
            width:r.wPct*f.wPct/100,height:r.hPct*f.hPct/100
          }));
        }),
        isDirty:false,status:"COMPLETED"
      };
    })
  };
}

export function needsSave(p:MangaPageResultData) {
  return Boolean(p.isDirty || p.finalUrl?.startsWith("data:") || (!p.studioPageId && !p.id.startsWith("comic_panel_")));
}

export function hasUnsavedPages(job:MangaTranslationJobData|null) {
  return Boolean(job?.pageResults?.some(needsSave));
}
