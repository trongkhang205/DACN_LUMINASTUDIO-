import {describe,expect,it} from "vitest";
import {editorChapters, chapterJob, hasUnsavedPages} from "@/lib/studio/editor-chapter";
import type {StudioProjectDTO} from "@/components/studio/types";

const page = (id:string,chapterId:string|null,pageNumber:number) => ({
  id,chapterId,projectId:"book",pageNumber,updatedAt:"v1",composedImageUrl:"/ink.jpg",
  panelsJson:JSON.stringify({panels:[],rawComposedUrl:"/clean.jpg",canvasBubbles:[]})
});
const book = {
  id:"book",title:"Mưa",comicChapters:[
    {id:"b",chapterNumber:2,title:"Ga tàu"},{id:"a",chapterNumber:1,title:"Mưa"},
    {id:"c",chapterNumber:3,title:"Trống"}],
  pages:[page("z","b",6),page("a","a",1),page("y","b",5),page("legacy",null,7),
    {...page("pending","b",4),composedImageUrl:null}]
} as unknown as StudioProjectDTO;

describe("Biên tập theo chương",()=>{
  it("keeps chapter order, empty chapters and legacy pages separate",()=>{
    expect(editorChapters(book).map(c=>[c.id,c.pages.length])).toEqual([["a",1],["b",2],["c",0],["unassigned",1]]);
  });
  it("opens only selected pages with the server version, raw background and original numbering",()=>{
    const job=chapterJob(book,"b");
    expect(job.pageResults?.map(p=>p.studioPageId)).toEqual(["y","z"]);
    expect(job.pageResults?.[0]).toMatchObject({studioPageVersion:"v1",studioChapterId:"b",studioPageNumber:5,
      studioProjectId:"book",pageIndex:0,originalUrl:"/clean.jpg",finalUrl:"/ink.jpg",bubbles:[]});
    expect(hasUnsavedPages(job)).toBe(false);
    expect(hasUnsavedPages({...job,pageResults:job.pageResults?.map(p=>({...p,isDirty:true}))})).toBe(true);
  });
  it("never falls back to another chapter",()=>{
    expect(()=>chapterJob(book,"missing")).toThrow();
    expect(()=>chapterJob(book,"c")).toThrow();
  });
});
