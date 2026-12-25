import {expect,it,vi} from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import {randomUUID} from "node:crypto";
import {assembleBeatSheet} from "@/lib/studio/chapter-beat-planner";
import {drawPage, Production} from "@/lib/studio/chapter-production";
import {emptyCheckpoint} from "@/lib/studio/chapter-execution";
import {parseStudioPagePayload} from "@/lib/studio/page-payload";
import {changeCount,totalPanels} from "@/lib/studio/page-plan";

vi.mock("@/lib/studio/image-gen",()=>({
  preencodeComicBatchPrompts:vi.fn(),
  generateStudioImage:async({seed}:{seed:number})=>({
    imageUrl:"/api/uploads/"+seed+".png",provider:"fixture",latencyMs:0,
    faces:[{xPct:40,yPct:42,wPct:20,hPct:18}],
  })
}));

it("exports each layout with matching frame order and dialogue away from the centre face",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"lumina-layout-"));
  const uploads=path.join(dir,"public","uploads");
  fs.mkdirSync(uploads,{recursive:true});
  const spy=vi.spyOn(process,"cwd").mockReturnValue(dir);
  const delay=global.setTimeout;
  const timer=vi.spyOn(global,"setTimeout").mockImplementation(((fn:()=>void,ms:number)=>delay(fn,ms===1500?0:ms)) as typeof setTimeout);
  try {
    for(let i=1;i<=6;i++)await sharp({create:{width:640,height:832,channels:3,background:{r:35*i,g:90,b:140}}})
      .png().toFile(path.join(uploads,i+".png"));
    for(const format of ["cinematic","manga_weekly","webtoon_standard"] as const){
      const sheet=assembleBeatSheet(format,15,"An tìm Minh",[],{});
      let plan=sheet.pagePlan!;
      if(format==="webtoon_standard"){
        for(let i=0;i<15;i++)plan=changeCount(plan,i,1+i%3);
      }
      if(format==="manga_weekly")plan.direction="rtl";
      const d=Production.parse({projectId:randomUUID(),chapterId:randomUUID(),approved:true,formatPreset:format,
        beatSheet:{...sheet,pagePlan:plan,estimatedPanels:totalPanels(plan)},artStyle:"manhwa_color",
        adaptiveResolution:true,lockedCharacterIds:[],renderMode:"draft_all"});
      const cp=emptyCheckpoint();
      for(const spec of plan.pages){
        const n=spec.index;
        cp.scriptsByPage[n]={layout:spec.layout,summary:"Ga",panels:Array.from({length:spec.panelCount},(_,i)=>({
          seed:i+1,cast:[],scene:1,shot:"wide",dialogue:"Ô "+(i+1),prompt:"a train station at night",
        }))};
        const page=await drawPage(d,cp,n,"qa",[],false,async()=>{});
        const payload=parseStudioPagePayload(page.panelsJson);
        expect(payload.panels).toHaveLength(spec.panelCount);
        expect(payload.canvasBubbles).toHaveLength(spec.panelCount);
        expect(payload.rawComposedUrl).not.toBe(page.composedImageUrl);
        const file=path.join(uploads,"studio","qa",path.basename(page.composedImageUrl));
        const {data,info}=await sharp(file).raw().toBuffer({resolveWithObject:true});
        payload.panelBounds!.forEach((r,i)=>{
          const b=payload.canvasBubbles![i];
          expect(b.translatedText).toBe("Ô "+(i+1));
          expect(b.readingOrder).toBe(i+1);
          const x=Math.floor((r.xPct+r.wPct/2)*info.width/100);
          const y=Math.floor((r.yPct+r.hPct/2)*info.height/100);
          expect(b.y+b.height).toBeLessThan(r.yPct+r.hPct*0.42);
          expect(Math.abs(data[(y*info.width+x)*info.channels]-35*(i+1))).toBeLessThan(6);
        });
      }
      expect(cp.panelTimesMs).toHaveLength(totalPanels(plan));
    }
  } finally {
    timer.mockRestore();
    spy.mockRestore();
    if(path.dirname(dir)===path.resolve(os.tmpdir()) && path.basename(dir).startsWith("lumina-layout-")){
      fs.rmSync(dir,{recursive:true,force:true});
    }
  }
},90000);
