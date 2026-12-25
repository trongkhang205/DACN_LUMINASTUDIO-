import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import {executeMangaScanBatch, type MangaScanBatchParams} from "@/lib/manga-scan-batch-core";

const db = vi.hoisted(() => ({ glossary: vi.fn() }));
vi.mock("@/lib/prisma", () => ({prisma:{
  storyGlossary:{ findMany:db.glossary }, story:{findUnique:async()=>({sourceUrl:null})},
}}));

let root:string, source:string, image:string;
const request = vi.fn();
const a = {id:"bubble_1",x:2,y:2,width:10,height:12,originalText:"Run!",translatedText:"Chạy!"};
const b = {...a,id:"bubble_2",x:20,originalText:"Stop!",translatedText:"Dừng!"};
it("does not cache fallback source text as a successful translation", async()=>{
  request.mockResolvedValueOnce(response([{...a, originalText:"A", translatedText:"A", provider:"original-untranslated"}]));
  expect(await scan()).toMatchObject({status:"PARTIAL",finalUrl:null});
});
const scan = async (options:Partial<MangaScanBatchParams>={}) =>
  (await executeMangaScanBatch({pages:[{imageUrl:"/demo/page.jpg",pageIdx:1}],
    sourceLang:"en",targetLang:"vi",...options})).results[0];
function response(bubbles:unknown[], extra:object={}) {
  return Response.json({pages:[{status:"SUCCESS",bubbles,inpainted_image_base64:image,final_image_base64:image,...extra}]});
}
beforeEach(async()=>{
  root=fs.mkdtempSync(path.join(os.tmpdir(),"lumina-g06-"));
  const folder=path.join(root,"public","demo");
  fs.mkdirSync(folder,{recursive:true});
  source=path.join(folder,"page.jpg");
  const bytes=await sharp({create:{width:48,height:60,channels:3,background:"#336699"}}).jpeg().toBuffer();
  fs.writeFileSync(source,bytes);
  image="data:image/jpeg;base64,"+bytes.toString("base64");
  vi.spyOn(process,"cwd").mockReturnValue(root);
  vi.stubGlobal("fetch",request.mockReset().mockImplementation(()=>response([a,b])));
  db.glossary.mockReset().mockResolvedValue([]);
});
afterEach(()=>{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if(path.dirname(root)===os.tmpdir() && path.basename(root).startsWith("lumina-g06-")){
    fs.rmSync(root,{recursive:true,force:true});
  }
});

it("does not cache a missing OCR response as a silent page",async()=>{
  request.mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([],{skipped_reason:"no_dialogue"}));
  expect(await scan()).toMatchObject({status:"FAILED",finalUrl:null});
  expect(await scan()).toMatchObject({status:"NO_DIALOGUE",skippedReason:"no_dialogue"});
  expect(await scan()).toMatchObject({cacheHit:"FULL",status:"NO_DIALOGUE"});
  expect(request).toHaveBeenCalledTimes(2);
});
it.each([["ko","早川 品工 h品"],["ko","7 ? 2"],["ja","待 ■"],["en","h O ?"],["en","Do not enter gate 7."]])(
  "flags damaged OCR or semantic mismatch for %s %s",async(sourceLang,originalText)=>{
    request.mockResolvedValueOnce(response([{...a,originalText,translatedText:"Hãy vào cổng 8."}]));
    expect(await scan({sourceLang})).toMatchObject({failedBubbleIds:["bubble_1"],finalUrl:null});
  });
it.each([
  ["ja","彼去","Hắn đi"],["ja","荷物1個 8 口 主 2 年2","Hành lý 1 kiện 8 người 2 năm 2"],
  ["auto","15x 儿の距離保 2 栏","Giữ khoảng cách 15 lần chiều dài, 2 hàng"],
  ["auto","品","Nhìn lại, em đã có những kỷ niệm không thể nào quên"],
])("keeps the original when the recognizer fragments %s %s",async(sourceLang,originalText,translatedText)=>{
  request.mockResolvedValueOnce(response([{...a,originalText,translatedText}]));
  expect(await scan({sourceLang})).toMatchObject({status:"PARTIAL",finalUrl:null});
});
it.each(["", "…", "Stop!", "Dừng 止まれ"])("retries only the invalid bubble %j before typesetting",async translatedText=>{
  request.mockResolvedValueOnce(response([a,{...b,translatedText}]))
    .mockResolvedValueOnce(Response.json({pages_bubbles:[[b]]}))
    .mockResolvedValueOnce(Response.json({final_image_base64:image,bubbles:[a,b]}));
  expect(await scan()).toMatchObject({status:"PARTIAL",failedBubbleIds:["bubble_2"],finalUrl:null});
  expect(await scan()).toMatchObject({status:"COMPLETE",bubbles:[{id:"bubble_1"},{id:"bubble_2"}]});
  expect(JSON.parse(request.mock.calls[1][1].body).pages_bubbles).toEqual([[expect.objectContaining({id:"bubble_2"})]]);
  expect(await scan()).toMatchObject({status:"COMPLETE",cacheHit:"FULL"});
  expect(request).toHaveBeenCalledTimes(3);
});
it("rejects duplicate IDs, blank source OCR, missing image and reordered typesetting IDs",async()=>{
  request.mockResolvedValueOnce(response([a,a]))
    .mockResolvedValueOnce(response([{...a,originalText:""}]))
    .mockResolvedValueOnce(response([a],{final_image_base64:""}));
  for(let i=0;i<3;i++) expect((await scan({forceRefresh:true})).finalUrl).toBeNull();
  await scan({forceRefresh:true});
  request.mockResolvedValueOnce(Response.json({final_image_base64:image,bubbles:[a,a]}));
  expect((await scan({textStyle:{fontScale:1.2}})).finalUrl).toBeNull();
});
it("changing only the font reuses text, other revisions isolate results",async()=>{
  const original=await scan({storyId:"s"});
  request.mockResolvedValueOnce(Response.json({final_image_base64:image,bubbles:[a,b]}));
  const restyled=await scan({storyId:"s",textStyle:{fontScale:1.2}});
  expect(restyled.finalUrl).toBeTruthy();
  expect(restyled.finalUrl).not.toBe(original.finalUrl);
  expect(request.mock.calls[1][0]).toMatch(/\/typeset$/);
  const revisions=[original.finalUrl];
  for(const opt of [{qualityMode:"high"},{sourceLang:"ja"},{prevContext:"An"}])
    revisions.push((await scan({storyId:"s",...opt})).finalUrl);
  db.glossary.mockResolvedValue([{original:"An",translated:"Ann"}]);
  revisions.push((await scan({storyId:"s"})).finalUrl);
  vi.stubEnv("OLLAMA_MODEL","new-model");
  revisions.push((await scan({storyId:"s"})).finalUrl);
  vi.stubEnv("AI_LOCAL_ONLY","1");
  revisions.push((await scan({storyId:"s"})).finalUrl);
  expect(revisions.every(Boolean)).toBe(true);
  expect(new Set(revisions).size).toBe(7);
});
it("discards a response if the bytes at the same URL changed during inference",async()=>{
  const preloadedBuffers=new Map();
  request.mockImplementationOnce(()=>{
    fs.appendFileSync(source,"changed");
    return response([a]);
  });
  expect(await scan({preloadedBuffers})).toMatchObject({status:"STALE",finalUrl:null});
  expect(await scan({preloadedBuffers})).toMatchObject({status:"COMPLETE",cacheHit:"BATCH_AI"});
});
it("one reader leaving cannot abort a shared job for another reader",async()=>{
  const ctrl=new AbortController();
  let release!:()=>void;
  request.mockImplementationOnce((_,init)=>new Promise((resolve,reject)=>{
    init.signal.addEventListener("abort",()=>reject(new Error("aborted")));
    release=()=>resolve(response([a]));
  }));
  const first=scan({signal:ctrl.signal}).catch(()=>null);
  await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(1));
  const second=scan();
  await new Promise(resolve=>setTimeout(resolve,20));
  ctrl.abort();
  release();
  expect(await second).toMatchObject({status:"COMPLETE",cacheHit:"INFLIGHT_SHARED"});
  await first;
  expect(request).toHaveBeenCalledTimes(1);
});
it("only keeps manually published chapter entries when the old automatic index lacks a source revision",async()=>{
  const cache=await import("@/lib/manga-chapter-cache");
  for (const kind of ["cache","published"]) {
    const folder=path.join(root,"public","uploads","manga",kind);
    fs.mkdirSync(folder,{recursive:true});
    fs.copyFileSync(source,path.join(folder,"page.jpg"));
  }
  await cache.recordChapterCachePages("chapter","vi",{0:"/api/uploads/manga/cache/page.jpg",1:"/api/uploads/manga/published/page.jpg"});
  for (const value of [cache.readChapterCacheIndex("chapter"),await cache.readChapterCacheIndexAsync("chapter")]) {
    expect(Object.keys(value.vi)).toEqual(["1"]);
  }
});
