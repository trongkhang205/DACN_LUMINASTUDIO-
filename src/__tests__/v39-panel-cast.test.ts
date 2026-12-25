import {expect,it,vi} from "vitest";
import type {StudioCharacter} from "@prisma/client";
import {resolvePanelSubjectConfig,sanitizeSpokenDialogue,scriptPage,drawPage,type Production} from "@/lib/studio/chapter-production";
import {assembleBeatSheet,lockLocation} from "@/lib/studio/chapter-beat-planner";
import {emptyCheckpoint,runChapterPhases} from "@/lib/studio/chapter-execution";
import {estimateClipTokens} from "@/lib/studio/styles";
import {extractComicDubbingLines} from "@/lib/studio/dubbing";
import {resolveCast,invalidCast,panelCast} from "@/lib/studio/panel-cast";

const {json,generate}=vi.hoisted(()=>({json:vi.fn(),generate:vi.fn()}));
vi.mock("@/lib/studio/chapter-ai",()=>({chapterJson:json}));
vi.mock("@/lib/studio/image-gen",()=>({generateStudioImage:generate,preencodeComicBatchPrompts:vi.fn()}));
vi.mock("@/lib/studio/page-composer",()=>({composeComicPageImage:async()=>({imageUrl:"/qa.jpg"})}));
const roster=["An","Minh An","Trang","Ông lão Hàn","Đội trưởng Hàn"].map((name,i)=>({
  id:"c"+i,name,alias:["Nhỏ","Đèn","An","Hàn","Hàn"][i],avatarUrl:"/"+i+".png",appearancePromptEn:"blue coat",
})) as StudioCharacter[];
const refs=(cast:string[],locked=roster)=>resolvePanelSubjectConfig({cast,shot:"medium",prompt:"walking"},locked).referenceImageUrls;
it("resolves IDs, NFC names before aliases and refuses ties and foreign IDs",()=>{
  expect(resolveCast("Minh An",roster)).toEqual({kind:"matched",id:"c1"});
  expect(resolveCast("An",roster)).toEqual({kind:"matched",id:"c0"});
  expect(resolveCast("Đèn".normalize("NFD"),roster)).toEqual({kind:"matched",id:"c1"});
  expect(resolveCast("Trang",[roster[0]])).toEqual({kind:"unlocked"});
  expect(resolveCast("Hàn",roster)).toEqual({kind:"ambiguous"});
  expect(invalidCast(["286d0f5c-0853-4314-b08a-12497cfa2fc0"],roster)).toBe(true);
  const twins=[roster[0],{...roster[1],name:"An"}];
  expect(invalidCast(["An"],twins)).toBe(true);
  expect(panelCast(["An"],["c1"],twins)).toEqual([{name:"An",id:"c1"}]);
  expect(panelCast(["An"],[],roster)).toEqual([]);
  expect(panelCast(["Địch","An"],["Địch"],roster)).toEqual([{name:"Địch",id:null}]);
  expect(panelCast(["An"],["An","Nhỏ"],roster)).toEqual([{name:"An",id:"c0"}]);
});
it("keeps visual cues for an unlocked solo character",()=>{
  const result=resolvePanelSubjectConfig({cast:["Trang"],shot:"medium",prompt:"adult woman, purple coat"},[roster[0]]);
  expect(result.subjectCountTag).toContain("1girl");
  expect(result.referenceImageUrls).toEqual([]);
});
for(const order of [roster,[...roster].reverse()]){
  it("matches full names and distinct references with "+order[0].name+" first",()=>{
    expect(refs(["Minh An","An"],order)).toEqual(["/1.png","/0.png"]);
    expect(refs(["Ông lão Hàn","Đội trưởng Hàn"],order)).toEqual(["/3.png","/4.png"]);
    expect(refs(["c2","Đèn","An"],order)).toEqual(["/2.png","/1.png"]);
    expect(refs(["Hàn"],order)).toEqual([]);
    expect(refs(["Minh An","Đèn"],order)).toEqual(["/1.png"]);
  });
}
it("never borrows a face based on a partial name",()=>{
  expect(refs(["Trang"],[roster[0]])).toEqual([]);
  expect(refs(["Tướng Hàn"],roster.slice(3))).toEqual([]);
});
it.each(["Chỉ còn một cách: chạy ngay!","Hẹn lúc 12:30 nhé.","Tin nhắn: 12:30","Đừng quên: còn một việc."])("keeps %s",text=>{
  expect(sanitizeSpokenDialogue(text)).toEqual({text});
});
it("strips technical headings without losing speech",()=>{
  expect(sanitizeSpokenDialogue("### TRANG 1: Bão\n**Khung 1 (Góc máy thấp):** **Chạy đi!**")).toEqual({text:"Chạy đi!"});
  expect(sanitizeSpokenDialogue("### TRANG 1 **Khung 1:** Còn ai không?").text).toBe("Còn ai không?");
  expect(sanitizeSpokenDialogue("Ông lão Hàn đáp: “Có.”")).toEqual({text:"Có.",extractedSpeaker:"Ông lão Hàn"});
});
it("drops markdown headings in the speaker field and resolves aliases",()=>{
  expect(sanitizeSpokenDialogue("Minh An: Đợi tôi!",[],roster,"**Khung 3 (Góc cao):**").extractedSpeaker).toBe("Minh An");
  expect(sanitizeSpokenDialogue("Đợi tôi!",[],roster,"Đèn").extractedSpeaker).toBe("Minh An");
});
const beatSheet=assembleBeatSheet("quick_demo",4,"Bến cảng",["An","Minh An"],{});
const scene=beatSheet.scenes[0];
const anchor=scene.locationAnchorEn;
it("passes distinct IDs to the script writer when locked names coincide",async()=>{
  const twins=[roster[0],{...roster[1],name:"An"}];
  const sheet=structuredClone(beatSheet);
  sheet.scenes[0].castNames=["c1","c0"];
  const panel={characters:["c1","c0"],shot:"wide",prompt:"two sailors waving",dialogue:""};
  json.mockResolvedValueOnce({summary:"Hai người",panels:Array(4).fill(panel)});
  const script=await scriptPage({beatSheet:sheet,formatPreset:"quick_demo"} as Production,emptyCheckpoint(),1,()=>{},twins);
  expect(json.mock.calls.at(-1)?.[1]).toContain('"castNames":["c1","c0"]');
  expect(script.panels[0].castIds).toEqual(["c1","c0"]);
  expect(resolvePanelSubjectConfig(script.panels[0],twins).referenceImageUrls).toEqual(["/1.png","/0.png"]);
});
it("passes reviewed cast and cleaned speech through the renderer, canvas and dubbing",async()=>{
  const d={beatSheet,formatPreset:"quick_demo",renderMode:"draft_all",artStyle:"manhwa_color"} as Production;
  const cp=emptyCheckpoint();
  const panel={characters:["Minh An","An"],shot:"medium",prompt:"raising a copper lantern, "+"mist ".repeat(160)};
  json.mockResolvedValueOnce({summary:"Cảnh",panels:[
    {...panel,dialogue:"**Khung 1 (Góc máy thấp):** Đèn: Đợi lúc 12:30."},
    {...panel,prompt:"opening the letter, "+anchor.slice(0,28),dialogue:"An: Chỉ còn một cách: chạy ngay!",speaker:"Minh An"},
    {...panel,prompt:"lifting the lamp "+"in ".repeat(160),dialogue:"Tin nhắn: đã tới.",speaker:"Khung 3 (Góc cao)"},
    {...panel,dialogue:"",sceneCategory:"scenery"},
  ]});
  const script=await scriptPage(d,cp,1,()=>{},roster);
  expect(script.panels[0]).toMatchObject({speaker:"Minh An",dialogue:"Đợi lúc 12:30.",castIds:["c1","c0"]});
  expect(script.panels[1]).toMatchObject({speaker:"Minh An",dialogue:"Chỉ còn một cách: chạy ngay!"});
  expect(script.panels[2].speaker).not.toContain("Khung");
  expect(script.panels[3].cast).toEqual([]);
  cp.scriptsByPage[1]=script;
  generate.mockResolvedValue({imageUrl:"/qa.png",faces:[],latencyMs:1,provider:"test"});
  vi.useFakeTimers();
  try {
    const stages: string[] = [];
    const task=drawPage(d,cp,1,"qa",roster,false,async stage=>{ if(stage) stages.push(stage); });
    await vi.runAllTimersAsync();
    const page=await task;
    expect(stages[0]).toContain("Đang nạp");
    expect(stages.filter(stage => stage.includes("Đang vẽ khung"))).toHaveLength(4);
    expect(stages.at(-1)).toContain("Đã vẽ 4/4 khung · Đang ghép trang");
    const first=generate.mock.calls[0][0];
    expect(first.referenceImageUrls).toEqual(["/1.png","/0.png"]);
    expect(first.prompt).toMatch(/^2boys.*raising a copper lantern/);
    expect(first.prompt.endsWith(anchor)).toBe(true);
    expect(estimateClipTokens(first.prompt)).toBeLessThanOrEqual(165);
    expect(generate.mock.calls[1][0].prompt.split(anchor.slice(0,24))).toHaveLength(2);
    expect(generate.mock.calls[2][0].prompt).toContain("lifting the lamp");
    expect(generate.mock.calls[3][0].referenceImageUrls).toEqual([]);
    const lines=extractComicDubbingLines([page]);
    expect(lines[0]).toMatchObject({speaker:"Minh An",text:"Đợi lúc 12:30."});
    expect(lines[1]).toMatchObject({speaker:"Minh An",text:"Chỉ còn một cách: chạy ngay!"});
  } finally {vi.useRealTimers();}
});
it("does not remove a location substring from an action",()=>{
  expect(lockLocation("1boy, boarding a train, rain",{...scene,locationAnchorEn:"rain"})).toBe("1boy, boarding a train, rain");
});
it.each(["word ".repeat(680),anchor+", "+anchor,anchor.slice(0,28),anchor.toUpperCase()])("reserves one complete trailing location %#",suffix=>{
  const prompt=lockLocation("1boy, running, "+suffix,scene);
  expect(prompt.startsWith("1boy, running")).toBe(true);
  expect(prompt.endsWith(anchor)).toBe(true);
  expect(prompt.toLowerCase().split(anchor.slice(0,24))).toHaveLength(2);
  expect(prompt.length).toBeLessThanOrEqual(2450);
  expect(estimateClipTokens(prompt)).toBeLessThanOrEqual(165);
});
it("preserves saved scripts when resuming a legacy chapter",async()=>{
  const cp=emptyCheckpoint();
  const old={summary:"legacy",panels:[{prompt:"waiting",dialogue:"Còn ai?",cast:["An"],scene:1,shot:"wide",seed:42}]};
  cp.scriptsByPage[1]=structuredClone(old);
  const script=vi.fn(async()=>({summary:"new",panels:[]}));
  await runChapterPhases(cp,2,{script,saveScript:vi.fn(),release:vi.fn(),render:async n=>"page"+n});
  expect(script.mock.calls).toHaveLength(1);
  expect(cp.scriptsByPage[1]).toEqual(old);
});
