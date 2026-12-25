import { z } from "zod";
import { CHAPTER_FORMAT_PRESETS as presets, type ChapterFormatPreset } from "./chapter-rules";
import { computePanelLayout } from "./layout-geometry";
import { suggestRhythm, type RhythmSpec } from "./panel-rhythm";

const layouts = ["single","webtoon_solo_cinematic","webtoon_duo_breath","webtoon_trio_flow",
  "grid_2x2","grid_3x2","manga_dynamic","manga_establishing","manga_impact_splash","manga_dialogue_rhythm"] as const;
export const PageSpec = z.object({
  index:z.number().int().min(1).max(40), layout:z.enum(layouts),
  panelCount:z.number().int().min(1).max(6), hero:z.boolean(),
  beatIds:z.array(z.string().max(32)).min(1).max(6), locked:z.boolean(),
});
export type PageSpec = z.infer<typeof PageSpec>;
export const PagePlan = z.object({
  version:z.literal(2), style:z.enum(["cinematic","webtoon","manga"]),
  direction:z.enum(["ltr","rtl"]), pages:z.array(PageSpec).min(1).max(40),
});
export type PagePlan = z.infer<typeof PagePlan>;
type Sheet = {
  totalPlannedPages:number;
  scenes:{sceneIndex:number;pageStart:number;pageEnd:number;heroSplashPage:number|null}[];
  rhythm?: RhythmSpec;
};

export const totalPanels = (plan:PagePlan) => plan.pages.reduce((n,p)=>n+p.panelCount,0);
export function layoutFor(style:PagePlan["style"],count:number,hero=false,opening=false):PageSpec["layout"] {
  if (!Number.isInteger(count) || count<1 || count>6) throw Error("Số khung không hợp lệ");
  if (style==="webtoon"){
    if(count>3) throw Error("Webtoon tối đa 3 khung");
    return (["webtoon_solo_cinematic","webtoon_duo_breath","webtoon_trio_flow"] as const)[count-1];
  }
  if(count===1)return "single";
  if(style==="cinematic")throw Error("Cinematic chỉ có một khung");
  if(count===2)return "grid_2x2";
  if(count===6)return "grid_3x2";
  return hero?"manga_impact_splash":opening?"manga_establishing":"manga_dynamic";
}

export function changeCount(plan:PagePlan,offset:number,count:number):PagePlan {
  const page=plan.pages[offset];
  if(!page)throw Error("Không tìm thấy trang");
  const layout=layoutFor(plan.style,count,page.hero);
  return {...plan,pages:plan.pages.map((p,i)=>i===offset?{...p,layout,panelCount:count,locked:true}:p)};
}

// Derive the legacy layout only when a sheet has no approved page plan.
export function buildPlan(format:ChapterFormatPreset,sheet:Sheet,previous?:PagePlan):PagePlan {
  const preset=presets[format];
  const style=format==="cinematic"?"cinematic":preset.mode==="webtoon_scroll"?"webtoon":"manga";
  const pages=Array.from({length:sheet.totalPlannedPages},(_,i)=>{
    const index=i+1;
    const scenes=sheet.scenes.filter(s=>s.pageStart<=index && s.pageEnd>=index);
    const hero=scenes.some(s=>s.heroSplashPage===index);
    const locked=previous?.style===style && previous.pages[i]?.locked;
    const panelCount=locked?previous.pages[i].panelCount:
      style==="webtoon" && hero && sheet.totalPlannedPages>15?1:preset.panels;
    const layout=locked?previous.pages[i].layout:layoutFor(style,panelCount,hero,scenes[0]?.pageStart===index);
    return {index,hero,panelCount,layout,locked:!!locked,beatIds:scenes.map(s=>"scene-"+s.sceneIndex)};
  });
  return {version:2,style,direction:style==="manga"?previous?.direction??"ltr":"ltr",pages};
}

export function planFits(format:ChapterFormatPreset,sheet:Sheet,plan:PagePlan):boolean {
  if(!PagePlan.safeParse(plan).success || plan.pages.length!==sheet.totalPlannedPages)return false;
  const baseExpected=buildPlan(format,sheet);
  const expected=sheet.rhythm ? suggestRhythm(baseExpected, sheet.rhythm.beats, sheet.rhythm.budget) : baseExpected;
  if(plan.style!==expected.style || (plan.style!=="manga"&&plan.direction!=="ltr"))return false;
  return plan.pages.every((p,i)=>{
    const e=expected.pages[i];
    if(p.index!==i+1 || p.hero!==e.hero || JSON.stringify(p.beatIds)!==JSON.stringify(e.beatIds))return false;
    if(!p.locked && (e.panelCount!==p.panelCount || e.layout!==p.layout))return false;
    if(p.locked){
      if(!["webtoon_standard","manga_weekly","cinematic"].includes(format))return false;
      if(plan.style==="webtoon" && p.panelCount>3 || plan.style==="cinematic" && p.panelCount!==1)return false;
      const allowed=[layoutFor(plan.style,p.panelCount,p.hero),layoutFor(plan.style,p.panelCount,p.hero,true)];
      if(!allowed.includes(p.layout))return false;
    }
    const {rects,pageW,pageH}=computePanelLayout(p.panelCount,p.layout,plan.direction);
    return rects.length===p.panelCount && rects.every((r,j)=>
      r.width>0 && r.height>0 && r.left>=0 && r.top>=0 && r.left+r.width<=pageW && r.top+r.height<=pageH &&
      rects.slice(0,j).every(o=>r.left>=o.left+o.width || o.left>=r.left+r.width || r.top>=o.top+o.height || o.top>=r.top+r.height));
  });
}

export const MAX_APPEND_BATCH_PAGES = 10;

export const AppendRequest = z.object({
  projectId: z.string().uuid(),
  chapterId: z.string().uuid(),
  requestId: z.string().uuid(),
  baseRevision: z.string().regex(/^[a-f0-9]{64}$/),
  pages: z.array(PageSpec).min(1).max(MAX_APPEND_BATCH_PAGES),
  instruction: z.string().trim().min(6).max(120000),
});
export type AppendRequest = z.infer<typeof AppendRequest>;

export function planAppendBatches(
  totalPages: number,
  maxPerBatch: number = MAX_APPEND_BATCH_PAGES
): {
  requiresSplitConfirmation: boolean;
  maxPerBatch: number;
  batches: number[];
} {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error("Số trang thêm phải là số nguyên dương.");
  }
  if (!Number.isInteger(maxPerBatch) || maxPerBatch < 1) {
    throw new Error("Giới hạn đợt nối không hợp lệ.");
  }
  const batches: number[] = [];
  let remaining = totalPages;
  while (remaining > 0) {
    const chunk = Math.min(remaining, maxPerBatch);
    batches.push(chunk);
    remaining -= chunk;
  }
  return {
    requiresSplitConfirmation: batches.length > 1,
    maxPerBatch,
    batches,
  };
}

export function formatAppendProgressVi(baseCount: number, addedCount: number, batchTotal: number): string {
  return `Đã lưu ${baseCount + addedCount} trang · đang thêm ${addedCount}/${batchTotal}`;
}
