import { expect,it } from "vitest";
import { assembleBeatSheet } from "@/lib/studio/chapter-beat-planner";
import { Production } from "@/lib/studio/chapter-production";
import { buildPlan, changeCount, planFits, totalPanels } from "@/lib/studio/page-plan";
import { computePanelLayout } from "@/lib/studio/layout-geometry";
import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import sharp from "sharp";
import { composeComicPageImage } from "@/lib/studio/page-composer";

it.each([["cinematic",15],["manga_weekly",75],["webtoon_standard",30]] as const)("15 pages %s",(format,total)=>{
  const sheet=assembleBeatSheet(format,15,"Hải đăng bên bờ biển",[],{});
  const plan=buildPlan(format,sheet);
  expect(plan.pages).toHaveLength(15);
  expect(totalPanels(plan)).toBe(total);
  expect(planFits(format,sheet,plan)).toBe(true);
  const data={projectId:randomUUID(),chapterId:randomUUID(),formatPreset:format,approved:true,
    beatSheet:{...sheet,pagePlan:plan},artStyle:"manhwa_color",adaptiveResolution:true,lockedCharacterIds:[],renderMode:"draft_all"};
  expect(Production.safeParse(data).success).toBe(true);
  expect(Production.safeParse({...data,beatSheet:{...sheet,pagePlan:{...plan,pages:plan.pages.slice(1)}}}).success).toBe(false);
  expect(Production.safeParse({...data,beatSheet:{...sheet,estimatedPanels:total+1}}).success).toBe(false);
});
it("locks custom pages, rejects mismatched slots, order, scene or hero",()=>{
  const format="webtoon_standard",s=assembleBeatSheet(format,15,"Đêm trên biển",[],{});
  let plan=buildPlan(format,s);
  for(let i=0;i<15;i++)plan=changeCount(plan,i,1+i%3);
  expect(totalPanels(plan)).toBe(30);
  expect(planFits(format,s,plan)).toBe(true);
  expect(buildPlan(format,s,plan).pages).toEqual(plan.pages);
  for(const invalid of [{index:0},{panelCount:2},{layout:"grid_2x2"},{hero:true},{beatIds:["bogus"]}]){
    const copy=structuredClone(plan);
    Object.assign(copy.pages[0],invalid);
    expect(planFits(format,s,copy)).toBe(false);
  }
});
it("mirrors positions, never panel content, and keeps six frames in bounds",()=>{
  const sheet=assembleBeatSheet("manga_weekly",15,"Chuyến tàu",[],{});
  const plan=buildPlan("manga_weekly",sheet);
  for(let count=1;count<=6;count++){
    const spec=changeCount(plan,1,count).pages[1];
    const ltr=computePanelLayout(count,spec.layout);
    const rtl=computePanelLayout(count,spec.layout,"rtl");
    expect(ltr.rects).toHaveLength(count);
    rtl.rects.forEach((r,i)=>{
      expect(r.left).toBe(ltr.pageW-ltr.rects[i].left-r.width);
      expect(r.top+r.height).toBeLessThanOrEqual(rtl.pageH);
      expect(r.left).toBeGreaterThanOrEqual(0);
    });
  }
  expect(()=>changeCount(plan,0,7)).toThrow();
});
it.each(["quick_demo","comic_us","manga_monthly_batched"] as const)("retains %s",format=>{
  const sheet=assembleBeatSheet(format,format==="quick_demo"?2:format==="comic_us"?20:40,"Cảnh biển",[],{});
  expect(totalPanels(buildPlan(format,sheet))).toBe(sheet.estimatedPanels);
});
it("composes six real slots in RTL without exchanging frame identity",async()=>{
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),"lumina-v40-"));
  const uploads=path.join(cwd,"public","uploads");
  fs.mkdirSync(uploads,{recursive:true});
  const urls=[];
  for(let i=1;i<=6;i++){
    await sharp({create:{width:640,height:832,channels:3,background:{r:i*35,g:20,b:40}}}).png().toFile(path.join(uploads,i+".png"));
    urls.push("/api/uploads/"+i+".png");
  }
  const spy=vi.spyOn(process,"cwd").mockReturnValue(cwd);
  try {
    const input={userId:"qa",panelImageUrls:urls,layout:"grid_3x2" as const,direction:"rtl" as const};
    const composed=await composeComicPageImage(input);
    const file=path.join(uploads,"studio","qa",path.basename(composed.imageUrl));
    expect(composed.panelBounds).toHaveLength(6);
    const pixels=await sharp(file).raw().toBuffer();
    for(const p of composed.panelBounds){
      const x=Math.round((p.xPct+p.wPct/2)*composed.width/100);
      const y=Math.round((p.yPct+p.hPct/2)*composed.height/100);
      expect(Math.abs(pixels[(y*composed.width+x)*3]-p.panelNumber*35)).toBeLessThan(5);
    }
    await expect(composeComicPageImage({...input,panelImageUrls:[...urls,"/uploads/gone.png"]})).rejects.toThrow();
  } finally {
    spy.mockRestore();
    if (path.dirname(cwd)===path.resolve(os.tmpdir()) && path.basename(cwd).startsWith("lumina-v40-")){
      fs.rmSync(cwd,{recursive:true,force:true});
    }
  }
});
