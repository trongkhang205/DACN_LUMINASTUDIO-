import { beforeEach, expect, it, vi } from "vitest";
import { SlidingPrefetchManager as windows } from "@/services/SlidingPrefetchManager";
import { MangaPreTranslateManager as jobs } from "@/services/MangaPreTranslateManager";
import { POST, DELETE } from "@/app/api/translation/prefetch-window/route";

const mocks = vi.hoisted(() => ({
  story: vi.fn(), chapters: vi.fn(), scan: vi.fn(), translate: vi.fn(), save: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  story: { findUnique: mocks.story }, chapter: { findMany: mocks.chapters },
  chapterImage: { findMany: async () => [{ url: "/same.jpg", order: 1 }] },
} }));
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, freemem: () => 4096 * 1024 * 1024 };
});
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("next-auth", () => ({ getServerSession: async () => ({user:{id:"u"}}) }));
vi.mock("@/lib/studio/gpu-focus", () => ({isGpuFocusActive:()=>false}));
vi.mock("@/lib/manga-chapter-cache", () => ({readChapterCacheIndexAsync:async()=>({vi:{0:"old.jpg"}})}));
vi.mock("@/lib/manga-scan-batch-core", () => ({executeMangaScanBatch:mocks.scan}));
vi.mock("@/lib/manga-translator/nmt-translator", () => ({ SmartFreeTranslator: {translateTexts:mocks.translate} }));
vi.mock("@/lib/chapter-translation-cache", () => ({
  normalizeTranslationLang:(lang:string)=>lang, saveCachedChapterTranslation:mocks.save,
  getCachedChapterTranslation:async()=>null, getChapterText:async(id:string)=>({
    id, title:"Title", contentOriginal:"The railway station is closed tonight.\n\nWe should walk back to the hotel.",
    contentRevision:1, glossaryRevision:1, authored:false,
  }),
}));

function deferred<T>() {
  let resolve!: (value:T)=>void;
  const promise = new Promise<T>(r=>{resolve=r;});
  return {promise,resolve};
}
const story={id:"book",title:"Book",type:1,isApproved:true};
const rows=["one","two","three"].map((id,i)=>({id,title:id,chapterNumber:i+1,images:[{order:1,url:"/same.jpg"}]}));
const params={requesterKey:"alice",storyId:"book",currentChapterId:"one",targetLang:"ko",windowSize:1,allowMangaGpu:true};
const output={results:[{pageIdx:0,finalUrl:"/translated.jpg",status:"COMPLETE"}]};
const flush=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv("AI_LOCAL_ONLY","false");
  mocks.story.mockResolvedValue(story);
  mocks.chapters.mockResolvedValue(rows);
  mocks.scan.mockResolvedValue(output);
  return ()=>{vi.unstubAllEnvs()};
});

it("limits the database read and never advances from a foreign cursor",async()=>{
  const result = await windows.scheduleWindow({...params, currentChapterId:"outside"});
  expect(mocks.chapters).toHaveBeenCalledWith(expect.objectContaining({
    cursor:{id:"outside"}, take:2, where:{storyId:"book"},
  }));
  expect(result.scheduledIds).toEqual([]);
  expect(mocks.scan).not.toHaveBeenCalled();
});

it("a late lookup cannot take over a newer chapter or language",async()=>{
  const slow=deferred<typeof story>();
  mocks.story.mockReturnValueOnce(slow.promise);
  const old=windows.scheduleWindow(params);
  await windows.scheduleWindow({...params,currentChapterId:"two",targetLang:"ja"});
  slow.resolve(story);
  expect((await old).scheduledIds).toEqual([]);
  await flush();
  expect(mocks.scan.mock.calls.map(([x])=>[x.chapterId,x.targetLang])).toEqual([["three","ja"]]);
});

it("one reader leaves a shared page, then last reader leaves for the final chapter",async()=>{
  const task=deferred<typeof output>();
  mocks.scan.mockReturnValueOnce(task.promise);
  await windows.scheduleWindow(params);
  await windows.scheduleWindow({...params,requesterKey:"bob"});
  await flush();
  const signal=mocks.scan.mock.calls[0][0].signal;
  await windows.scheduleWindow({...params,currentChapterId:"three"});
  expect(signal.aborted).toBe(false);
  await windows.scheduleWindow({...params,requesterKey:"bob",currentChapterId:"three"});
  task.resolve(output);
  await flush();
  expect(signal.aborted).toBe(true);
  expect(mocks.scan).toHaveBeenCalledTimes(1);
});

it("a replacement waits for the old slot to drain and rechecks the source even with a legacy URL index",async()=>{
  const task=deferred<typeof output>();
  mocks.scan.mockReturnValueOnce(task.promise);
  await windows.scheduleWindow(params);
  await flush();
  await windows.scheduleWindow({...params,targetLang:"vi"});
  expect(mocks.scan).toHaveBeenCalledTimes(1);
  task.resolve(output);
  await flush();
  expect(mocks.scan.mock.calls.map(([x])=>x.targetLang)).toEqual(["ko","vi"]);
});

it("returns a request ID and ignores a delayed DELETE for another request",async()=>{
  const readerId=crypto.randomUUID(),requestId=crypto.randomUUID();
  const body=(id:string)=>new Request("http://localhost",{method:"POST",body:JSON.stringify({...params,readerId,requestId:id})});
  const task=deferred<typeof output>();
  mocks.scan.mockReturnValueOnce(task.promise);
  const response=await POST(body(requestId));
  await flush();
  expect(await response.json()).toMatchObject({requestId,scheduledIds:["two"]});
  const signal=mocks.scan.mock.calls[0][0].signal;
  await DELETE(body(crypto.randomUUID()));
  expect(signal.aborted).toBe(false);
  await DELETE(body(requestId));
  expect(signal.aborted).toBe(true);
  task.resolve(output);
  await flush();
});

it("does not enqueue a cancelled request arriving after DELETE",async()=>{
  const paramsWithId={...params,readerId:crypto.randomUUID(),requestId:crypto.randomUUID()};
  const body=()=>new Request("http://localhost",{method:"POST",body:JSON.stringify(paramsWithId)});
  await DELETE(body());
  expect(await (await POST(body())).json()).toMatchObject({scheduledIds:[]});
  await flush();
  expect(mocks.scan).not.toHaveBeenCalled();
});

it("does not send chapters to remote NMT in local mode",async()=>{
  vi.stubEnv("AI_LOCAL_ONLY","true");
  mocks.story.mockResolvedValue({...story,type:0});
  await windows.scheduleWindow(params);
  await flush();
  expect(mocks.translate).not.toHaveBeenCalled();
});

it("does not cache a batch that omits the second paragraph",async()=>{
  mocks.story.mockResolvedValue({...story,type:0});
  mocks.translate.mockResolvedValueOnce(["Tiêu đề"]).mockResolvedValueOnce(["Ga đường sắt đóng cửa tối nay."]);
  await windows.scheduleWindow({...params,targetLang:"vi"});
  await flush();
  expect(mocks.translate.mock.calls[1][0]).toHaveLength(2);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("admin retries the source and fails a job missing a page result",async()=>{
  mocks.chapters.mockResolvedValue([rows[0]]);
  mocks.scan.mockResolvedValue({results:[]});
  const job=await jobs.startStoryPreTranslate({storyId:"book",targetLang:"vi"});
  await flush();
  expect(job).toMatchObject({status:"FAILED",failedPages:1,donePages:0,doneChapters:0});
});

it("a late response cannot alter progress after cancellation",async()=>{
  mocks.chapters.mockResolvedValue([rows[0]]);
  const task=deferred<typeof output>();
  mocks.scan.mockReturnValueOnce(task.promise);
  const job=await jobs.startStoryPreTranslate({storyId:"book",targetLang:"ko"});
  await flush();
  expect(jobs.cancelJob(job.id)).toBe(true);
  task.resolve(output);
  await flush();
  expect(job).toMatchObject({status:"CANCELLED",donePages:0,doneChapters:0});
});

it("a repeated scheduling call on the same tab does not abort its own in-flight scan",async()=>{
  const task=deferred<typeof output>();
  mocks.scan.mockReturnValueOnce(task.promise);
  await windows.scheduleWindow(params);
  await flush();
  const signal=mocks.scan.mock.calls[0][0].signal;
  await windows.scheduleWindow({...params});
  task.resolve(output);
  await flush();
  expect(signal.aborted).toBe(false);
  expect(mocks.scan).toHaveBeenCalledTimes(1);
});

it("a partial result carrying a fallback URL cannot complete an admin job",async()=>{
  mocks.chapters.mockResolvedValue([rows[0]]);
  mocks.scan.mockResolvedValue({results:[{pageIdx:0,finalUrl:"/same.jpg",status:"PARTIAL"}]});
  const job=await jobs.startStoryPreTranslate({storyId:"book",targetLang:"ja"});
  await flush();
  expect(job).toMatchObject({status:"FAILED",failedPages:1,donePages:0});
});

it("a successful background request saves only to its original chapter revision and locale",async()=>{
  mocks.story.mockResolvedValue({...story,type:0});
  mocks.translate.mockResolvedValueOnce(["Tiêu đề"]).mockResolvedValueOnce(["Ga đường sắt đóng cửa tối nay.","Chúng ta nên đi bộ về khách sạn."]);
  await windows.scheduleWindow({...params,targetLang:"vi"});
  await flush();
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.save.mock.calls[0]).toEqual([expect.objectContaining({id:"two",contentRevision:1,glossaryRevision:1}),"vi","Tiêu đề",expect.stringContaining("đi bộ")]);
});

it("a delayed novel batch after changing languages never updates the old cache",async()=>{
  mocks.story.mockResolvedValue({...story,type:0});
  const late=deferred<string[]>();
  mocks.translate.mockResolvedValueOnce(["Tiêu đề"]).mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(["駅"]).mockResolvedValueOnce(["今夜、駅は閉まっています。","ホテルまで歩きましょう。"]);
  await windows.scheduleWindow({...params,targetLang:"vi"});
  await flush();
  await windows.scheduleWindow({...params,targetLang:"ja"});
  late.resolve(["Ga đường sắt đóng cửa tối nay.","Chúng ta nên đi bộ về khách sạn."]);
  await flush();
  expect(mocks.save.mock.calls.map(call=>call[1])).toEqual(["ja"]);
});

it("requires a verified translation state even when the batch returns a URL",async()=>{
  mocks.chapters.mockResolvedValue([rows[0]]);
  mocks.scan.mockResolvedValue({results:[{pageIdx:0,finalUrl:"/old.jpg"}]});
  const job=await jobs.startStoryPreTranslate({storyId:"book",targetLang:"ja"});
  await flush();
  expect(job).toMatchObject({status:"FAILED",failedPages:1,donePages:0});
});

it("counts verified cached pages and pages without dialogue exactly once",async()=>{
  mocks.chapters.mockResolvedValue([{...rows[0],images:[...rows[0].images,{order:2,url:"/silent.jpg"}]}]);
  mocks.scan.mockResolvedValue({results:[{pageIdx:0,finalUrl:"/ok.jpg",status:"COMPLETE",cacheHit:"FULL"},
    {pageIdx:1,finalUrl:"/silent.jpg",status:"NO_DIALOGUE"}]});
  const job=await jobs.startStoryPreTranslate({storyId:"book",targetLang:"ja"});
  await flush();
  expect(job).toMatchObject({status:"COMPLETED",cachedPages:1,failedPages:0,donePages:2,doneChapters:1});
});

it("maps silent pages to the current original and rejects missing, duplicate and partial responses",async()=>{
  const {scanReaderPages}=await import("@/lib/reader-manga-session");
  const pages=Array.from({length:4},(_,pageIdx)=>({pageIdx,imageUrl:"/page"+pageIdx}));
  const controller=new AbortController();
  const request=async()=>Response.json({results:[
    {pageIdx:0,status:"NO_DIALOGUE",finalUrl:"/rendered"},
    {pageIdx:1,status:"PARTIAL",finalUrl:"/bad.jpg",failedBubbleIds:["line"]},
    {pageIdx:2,status:"COMPLETE",finalUrl:"/duplicated"},
    {pageIdx:2,status:"COMPLETE",finalUrl:"/duplicated"},
  ]});
  const result=await scanReaderPages({pages,chapterId:"c1",storyId:"s",targetLang:"vi",prevContext:"context",textStyle:{}},controller.signal,request);
  expect(result).toMatchObject({
    0:{status:"NO_DIALOGUE",url:"/page0"},
    1:{status:"PARTIAL",url:null,failedBubbleIds:["line"],context:"context"},
    2:{status:"FAILED",url:null},3:{status:"FAILED",url:null},
  });
});

it("discards a late scan result even when the network ignores cancellation",async()=>{
  const {scanReaderPages}=await import("@/lib/reader-manga-session");
  const pages=[{pageIdx:1,imageUrl:"/same"}];
  const controller=new AbortController();
  const response=deferred<Response>();
  const result=scanReaderPages({pages,chapterId:"c1",storyId:"s",targetLang:"vi",prevContext:"",textStyle:{}},controller.signal,()=>response.promise);
  controller.abort();
  response.resolve(Response.json({results:[{pageIdx:1,status:"COMPLETE",finalUrl:"/old"}]}));
  expect(await result).toBeNull();
});
