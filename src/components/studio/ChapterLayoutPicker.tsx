"use client";

import { useState } from "react";
import { CHAPTER_FORMAT_PRESETS as presets, type ChapterFormatPreset } from "@/lib/studio/chapter-rules";
import { buildPlan, changeCount, type PagePlan } from "@/lib/studio/page-plan";
import type { ChapterBeatSheet } from "@/lib/studio/chapter-beat-planner";
import { computePanelLayout, type PageLayoutTemplate } from "@/lib/studio/layout-geometry";

const choices = [
  ["cinematic","Cinematic","Một ảnh trọn trang","single",1],
  ["manga_weekly","Manga","1–6 khung mỗi trang","manga_dynamic",5],
  ["webtoon_standard","Webtoon","Cuộn dọc, 1–3 khung","webtoon_duo_breath",2],
] as const;

function Sketch({layout,count,rtl=false}:{layout:PageLayoutTemplate;count:number;rtl?:boolean}){
  const {pageW,pageH,rects}=computePanelLayout(count,layout,rtl?"rtl":"ltr");
  return <svg aria-hidden="true" viewBox={`0 0 ${pageW} ${pageH}`} className="mx-auto h-20 w-full">
    {rects.map((r,i)=><g key={i}>
      <rect x={r.left+10} y={r.top+10} width={r.width-20} height={r.height-20}
        fill="currentColor" fillOpacity={i===0?0.23:0.08} stroke="currentColor" strokeWidth="14" rx="15"/>
      <text x={r.left+r.width/2} y={r.top+r.height/2} dominantBaseline="central" textAnchor="middle"
        fontSize="164" fill="currentColor">{i+1}</text>
    </g>)}
  </svg>
}

export function LayoutChoices({value,choose,disabled}:{value:ChapterFormatPreset;choose:(format:ChapterFormatPreset)=>void;disabled:boolean}){
  return <div className="grid grid-cols-3 gap-2" role="group" aria-label="Phong cách truyện">
    {choices.map(([id,title,detail,layout,count])=><button key={id} type="button" disabled={disabled}
      data-testid={"format-"+id} aria-pressed={value===id} onClick={()=>choose(id)}
      className="min-w-0 rounded-xl border border-pink-400/30 px-1 py-3 hover:bg-pink-400/5 aria-pressed:border-[#E91E8C] aria-pressed:bg-pink-400/10">
      <Sketch layout={layout} count={count}/>
      <strong className="mt-2 block">{title}</strong>
      <span className="mt-1 block text-[11px]">{detail}</span>
    </button>)}
  </div>
}

type EditorProps={format:ChapterFormatPreset;sheet:ChapterBeatSheet;change:(plan:PagePlan)=>void;disabled:boolean};
export function ChapterLayoutPicker({format,sheet,change,disabled}:EditorProps){
  const [index,setIndex]=useState(0);
  const plan=sheet.pagePlan ?? buildPlan(format,sheet);
  const offset=Math.min(index,plan.pages.length-1);
  const page=plan.pages[offset];
  const custom=choices.some(([id])=>id===format);
  const max=plan.style==="manga"?6:plan.style==="webtoon"?3:1;
  const input="rounded-lg border border-pink-400/40 bg-transparent px-2 py-2";
  const unlocked=()=>buildPlan(format,sheet,{...plan,pages:plan.pages.map((p,i)=>i===offset?{...p,locked:false}:p)});
  return <fieldset disabled={disabled} className="min-w-0 rounded-xl border border-pink-400/30 p-3">
    <legend className="px-1 font-bold">Bố cục từng trang</legend>
    <div className="flex flex-wrap items-center gap-3">
      <div className="w-16"><Sketch count={page.panelCount} layout={page.layout} rtl={plan.direction==="rtl"}/></div>
      <label>Trang <select aria-label="Trang xem trước" className={input} value={offset} onChange={e=>setIndex(Number(e.target.value))}>
        {plan.pages.map((p,i)=><option key={i} value={i}>{p.index} · {p.panelCount} khung{p.hero?" ★":""}{p.locked?" · đã khóa":""}</option>)}
      </select></label>
      {custom && max>1 && <label>Khung <select aria-label="Số khung trang đang xem" className={input} value={page.panelCount}
        onChange={e=>change(changeCount(plan,offset,Number(e.target.value)))}>
        {Array.from({length:max},(_,i)=><option value={i+1} key={i}>{i+1}</option>)}
      </select></label>}
      {format==="manga_weekly" && <label>Hướng đọc <select aria-label="Hướng đọc" value={plan.direction} className={input}
        onChange={e=>change({...plan,direction:e.target.value==="rtl"?"rtl":"ltr"})}>
        <option value="ltr">Trái sang phải</option><option value="rtl">Phải sang trái</option>
      </select></label>}
      {custom && max>1 && <button type="button" className={input} onClick={()=>change(page.locked?unlocked():{...plan,pages:plan.pages.map((p,i)=>i===offset?{...p,locked:true}:p)})}>
        {page.locked?"Khôi phục tự động":"Khóa bố cục trang"}
      </button>}
    </div>
    {custom && max>1 && <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={input} onClick={()=>change(plan.pages.reduce((next,_,i)=>changeCount(next,i,presets[format].panels),plan))}>
        Cố định {presets[format].panels} khung mọi trang
      </button>
      <button type="button" className={input} onClick={()=>change(plan.pages.reduce((next,p,i)=>{
        if(p.locked)return next;
        const scene=sheet.scenes.find(s=>p.index>=s.pageStart&&p.index<=s.pageEnd);
        const count=p.hero?1:scene?.pageStart===p.index?(max===3?2:3):scene?.pacingGoal==="escalation"?max:max-1;
        return changeCount(next,i,count);
      },plan))}>Đổi theo nhịp cảnh ở trang chưa khóa</button>
      <button type="button" className={input} onClick={()=>change({...buildPlan(format,sheet),direction:plan.direction})}>Đặt lại các trang</button>
    </div>}
    <p className="mt-2">Số trong ô là thứ tự đọc. ★ đánh dấu trang cao trào. Chỉnh số khung sẽ khóa bố cục trang đó.</p>
  </fieldset>
}
