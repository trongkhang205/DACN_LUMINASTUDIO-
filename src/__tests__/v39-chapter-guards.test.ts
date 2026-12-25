import {randomUUID} from "node:crypto";
import {expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {DELETE} from "@/app/api/studio/projects/[id]/chapters/route";
import {PATCH} from "@/app/api/studio/jobs/[id]/route";
import {assembleBeatSheet} from "@/lib/studio/chapter-beat-planner";
import {emptyCheckpoint} from "@/lib/studio/chapter-execution";
import {checkpoint,readOperation} from "@/lib/studio/chapter-worker";
import type {StudioRenderJob} from "@prisma/client";

const {db,unlink}=vi.hoisted(()=>({db:{},unlink:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:db}));
vi.mock("@/lib/auth",()=>({authOptions:{}}));
vi.mock("next-auth",()=>({getServerSession:async()=>({user:{id:"owner"}})}));
vi.mock("@/lib/studio/page-composer",()=>({deleteStudioUploadSafely:unlink}));

it.each(["job","image"])("guards deletion while the chapter has a pending %s reference",async kind=>{
  const ch={id:"part",projectId:"p",userId:"owner",publishedChapterId:null,
    pages:[{composedImageUrl:"/api/uploads/studio/owner/2.png",panelsJson:"{}"}]};
  const remove=vi.fn();
  Object.assign(db,{
    $transaction:(run:(tx:object)=>unknown)=>run(db),$queryRaw:()=>[{id:"p"}],
    studioComicChapter:{findUnique:()=>ch,findFirst:()=>ch,delete:remove,findMany:()=>[]},
    studioComicPage:{deleteMany:remove},
    studioRenderJob:{count:()=>kind==="job"?1:0},
    chapterImage:{count:()=>kind==="image"?1:0},
  });
  const result=await DELETE(new NextRequest("http://localhost/?chapterId=part"),{params:Promise.resolve({id:"p"})});
  expect(result.status).toBe(409);
  expect(remove).not.toHaveBeenCalled();
  expect(unlink).not.toHaveBeenCalled();
});

it("keeps malformed checkpoints out of the UI and refuses to resume them",()=>{
  const row={payloadJson:'{"beatSheet":{"totalPlannedPages":2}}',
    resultJson:'{"pageIds":null,"upgradedHeroPages":null}'} as StudioRenderJob;
  expect(readOperation(row)).toBeNull();
  expect(checkpoint(row)).toMatchObject({pageIds:[],upgradedHeroPages:[]});
});

it("retires a paused job whose original chapter is already gone",async()=>{
  const projectId=randomUUID(), chapterId=randomUUID();
  const payload={projectId,chapterId,approved:true,artStyle:"manhwa_color",formatPreset:"quick_demo",
    renderMode:"draft_all",adaptiveResolution:true,lockedCharacterIds:[],
    beatSheet:assembleBeatSheet("quick_demo",2,"Bến cảng",[],{})};
  const job={id:"job",userId:"owner",projectId,status:"PAUSED",payloadJson:JSON.stringify(payload),
    resultJson:JSON.stringify(emptyCheckpoint())};
  const updateMany=vi.fn(async()=>({count:1}));
  Object.assign(db,{
    $transaction:async(run:(tx:object)=>unknown)=>run(db),$queryRaw:()=>[],
    studioRenderJob:{findFirst:()=>job,updateMany},
    studioComicChapter:{findFirst:()=>null,updateMany:()=>({count:0})},
  });
  const result=await PATCH(new NextRequest("http://localhost/",{method:"PATCH",body:'{"action":"cancel"}'}),
    {params:Promise.resolve({id:job.id})});
  expect(await result.json()).toMatchObject({success:true,status:"CANCELLED"});
});
