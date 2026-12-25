import {expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {GET as list} from "@/app/api/studio/jobs/route";
import {GET as detail, PATCH} from "@/app/api/studio/jobs/[id]/route";
import {GET as health} from "@/app/api/health/route";
import {expiredLease,currentLease} from "@/lib/studio/chapter-execution";

const {job,db}=vi.hoisted(()=>{
  const job={id:"job",projectId:"p",userId:"user",jobType:"chapter_production",status:"PAUSED",payloadJson:"{",resultJson:"{"};
  return {job,db:{$queryRawUnsafe:vi.fn(async()=>[1]),studioRenderJob:{
    updateMany:vi.fn(async()=>({count:0})),findMany:vi.fn(async()=>[job]),
    findUnique:vi.fn(async()=>job),findFirst:vi.fn(async()=>job),
  }}};
});
vi.mock("@/lib/prisma",()=>({prisma:db}));
vi.mock("@/lib/auth",()=>({authOptions:{}}));
vi.mock("next-auth",()=>({getServerSession:async()=>({user:{id:"user"}})}));
const url="http://localhost/api/studio/jobs?chapters=1";
const params={params:Promise.resolve({id:"job"})};
it("keeps a broken legacy row visible without claiming or recovering on GET",async()=>{
  const result=await list(new NextRequest(url));
  expect(result.status).toBe(200);
  expect((await result.json()).jobs[0]).toMatchObject({id:job.id,operation:null,pageIds:[]});
  expect((await detail(new NextRequest(url),params)).status).toBe(200);
  expect(db.studioRenderJob.updateMany).not.toHaveBeenCalled();
});
it("refuses to resume an unreadable payload",async()=>{
  const response=await PATCH(new NextRequest(url,{method:"PATCH",body:JSON.stringify({action:"resume"})}),params);
  expect(response.status).toBe(409);
  expect((await response.json()).code).toBe("CHECKPOINT_INCOMPLETE");
});
it("requires strictly over ninety seconds to expire a lease",()=>{
  expect(expiredLease(new Date(0),90000)).toBe(false);
  expect(expiredLease(new Date(0),90001)).toBe(true);
});
it("distinguishes readable content from missing models even when HTTP is 200",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({models:[],model_ready:false}));
  try{
    const response=await health();
    expect((await response.json()).capabilities).toEqual({read:true,translate:true,render:false,localAI:false});
  }finally{vi.unstubAllGlobals()}
});

it("fences a stale worker on each write even when no replacement has started",()=>{
  const beforeSleep=currentLease("job","abc",90000);
  const afterSleep=currentLease("job","abc",180001);
  expect(beforeSleep.updatedAt.gte.getTime()).toBe(0);
  expect(afterSleep.updatedAt.gte.getTime()).toBeGreaterThan(90000);
  expect(afterSleep.resultJson).toEqual(beforeSleep.resultJson);
});
