import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/studio/projects/[id]/publish-catalog/route";

const { db, invalidate } = vi.hoisted(() => ({ db: {}, invalidate: vi.fn() }));
vi.mock("@/lib/studio/page-composer", () => ({ validateStudioImage: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/story-delete", () => ({ revalidateCatalogCaches: invalidate }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "owner" } }) }));

function chapter(id: string, chapterNumber: number, status = "COMPLETED") {
  return { id, title: id, chapterNumber, status, publishedChapterId: null as string | null,
    plannedPages: 1, pages: [{ pageNumber: 1, composedImageUrl: id as string | null }] };
}
type Stored = { id:string; title:string; chapterNumber:number; storyId:string; images:string[] };
let chapters: ReturnType<typeof chapter>[];
let stored: Stored[];
let story: string | null;
let visible: boolean;
const post = () => POST(new NextRequest("http://localhost/", {method:"POST"}), {params:Promise.resolve({id:"p"})});
const listing = () => [...stored].sort((a,b)=>a.chapterNumber-b.chapterNumber).map(c=>[c.id,...c.images]);

beforeEach(() => {
  invalidate.mockClear();
  chapters = [chapter("A",1),chapter("B",2)];
  stored = [];
  story = null;
  visible = false;
  const lookup = ({where}:{where:{id?:string;chapterNumber?:number}}) =>
    stored.find(c => where.id ? c.id===where.id : c.chapterNumber===where.chapterNumber);
  Object.assign(db, {
    $transaction: (run:(tx:object)=>unknown) => run(db),
    $queryRaw: async () => [{id:"p"}],
    studioProject: {
      findUnique: () => ({ id:"p",userId:"owner",publishedStoryId:story,comicChapters:chapters,
        pages:chapters.flatMap(c=>c.pages), novelChapters:[] }),
      count: () => 1,
      update: ({data}:{data:{publishedStoryId:string}}) => { story=data.publishedStoryId; visible=true; },
    },
    studioRenderJob: {findMany:()=>[]},
    story: {findUnique:()=>({id:story}),update:()=>({id:story}),create:()=>({id:"S"})},
    chapter: {
      findFirst: lookup, findUnique: lookup, findMany:()=>stored.filter(c=>c.storyId===story),
      update: ({where,data}:{where:{id:string};data:Partial<Stored>}) => Object.assign(lookup({where})!,data),
      create: ({data}:{data:Stored}) => {
        const row = {...data,id:"c"+stored.length,images:[]};
        stored.push(row);
        return row;
      },
    },
    chapterImage: {
      findMany: ({where}:{where:{chapterId:string}}) => lookup({where:{id:where.chapterId}})!.images.map((url,i)=>({order:i+1,url})),
      deleteMany: ({where}:{where:{chapterId:string}}) => {lookup({where:{id:where.chapterId}})!.images=[];},
      create: ({data}:{data:{chapterId:string;url:string}}) => lookup({where:{id:data.chapterId}})!.images.push(data.url),
    },
    studioComicChapter: {
      count:()=>0,
      update: ({where,data}:{where:{id:string};data:object}) => Object.assign(chapters.find(c=>c.id===where.id)!,data),
    },
  });
});
it("does not overwrite a dated unverified manual translation when republishing a novel",async()=>{
  story="S";
  const row={id:"one",title:"old",storyId:story,chapterNumber:1,images:[],contentOriginal:"source",
    contentTranslated:"manual",translatedAt:new Date()};
  stored.push(row);
  Object.assign(db,{studioProject:{findUnique:()=>({id:"p",userId:"owner",publishedStoryId:story,
    workType:"NOVEL_ORIGINAL",comicChapters:[],pages:[],novelChapters:[{chapterNumber:1,title:"new",content:"edited"}]}),
    count:()=>1,update:vi.fn()}});
  expect((await post()).status).toBe(200);
  expect(row.contentOriginal).toBe("edited");
  expect(row.contentTranslated).toBe("manual");
});
it("publishes A/B twice with stable IDs",async()=>{
  for(let i=0;i<2;i++){
    expect((await post()).status).toBe(200);
    expect(listing()).toEqual([["c0","A"],["c1","B"]]);
  }
});
it("inserts X without taking B's ID",async()=>{
  await post();
  chapters.splice(1,0,chapter("X",1.5));
  for(let i=0;i<2;i++){
    expect(await (await post()).json()).toMatchObject({syncedChapters:3});
    expect(listing()).toEqual([["c0","A"],["c2","X"],["c1","B"]]);
    expect(chapters[1].chapterNumber).toBe(1.5);
  }
});
it.each(["DRAFT","RENDERING","STORYBOARDED","partial","empty"])("rejects %s before publication", async kind=>{
  chapters=[chapter("A",1,kind==="partial"||kind==="empty"?"COMPLETED":kind)];
  if(kind==="partial") chapters[0].pages.push({pageNumber:2,composedImageUrl:null});
  if(kind==="empty") chapters[0].pages=[];
  const response=await post();
  expect(response.status).toBe(422);
  expect((await response.json()).code).toBe("NO_PUBLISHABLE_CHAPTERS");
  expect([story,visible,stored]).toEqual([null,false,[]]);
  expect(invalidate).not.toHaveBeenCalled();
});
it.each(["duplicate","foreign","unlinked","missing image"])("preserves catalog for %s link",async kind=>{
  await post();
  if(kind==="duplicate") chapters[1].publishedChapterId="c0";
  if(kind==="foreign") stored[1].storyId="other";
  if(kind==="unlinked") chapters[1].publishedChapterId=null;
  if(kind==="missing image") chapters[1].pages[0].composedImageUrl=null;
  const response=await post();
  expect(response.status).toBe(409);
  expect((await response.json()).code).toBe("CATALOG_MAPPING_CONFLICT");
  expect(listing()).toEqual([["c0","A"],["c1","B"]]);
  expect(invalidate).toHaveBeenCalledTimes(1);
});

it("rejects duplicate page numbers and incomplete plans before any write",async()=>{
  chapters[1].plannedPages=2;
  expect((await post()).status).toBe(422);
  chapters[1].pages.push({...chapters[1].pages[0]});
  expect((await post()).status).toBe(422);
  expect(story).toBeNull();
});
it("blocks replacement of a published image",async()=>{
  await post();
  chapters[0].pages[0].composedImageUrl="changed";
  expect((await post()).status).toBe(409);
  expect(listing()).toEqual([["c0","A"],["c1","B"]]);
});
