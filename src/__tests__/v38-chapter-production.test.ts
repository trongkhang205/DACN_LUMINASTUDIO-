import { expect, it } from "vitest";
import { computePanelLayout, chapterStripHeights } from "@/lib/studio/layout-geometry";
import { computeFallbackPanelBounds } from "@/lib/studio/page-payload";
import { trimVietnameseCleanly } from "@/lib/studio/comic-ai";

it.each([
  ["webtoon_solo_cinematic", 1, 1360],
  ["webtoon_duo_breath", 2, 1680],
  ["webtoon_trio_flow", 3, 2280],
] as const)("keeps %s panels and bubble bounds aligned", (layout, count, height) => {
  const { pageW, pageH, rects, panelBounds } = computePanelLayout(count, layout);
  expect([pageW, pageH, rects.length]).toEqual([860, height, count]);
  expect(computeFallbackPanelBounds(count, layout)).toEqual(panelBounds);
  rects.forEach((r, i) => {
    expect(r.top + r.height).toBeLessThanOrEqual(height);
    if (i) {
      const gap = r.top - rects[i-1].top - rects[i-1].height;
      expect(gap).toBeGreaterThan(0);
      if (count === 2) expect(gap).toBe(140);
    }
    const b = panelBounds[i];
    expect(b.xPct).toBeGreaterThanOrEqual(0);
    expect(b.yPct).toBeGreaterThanOrEqual(0);
    expect(b.xPct + b.wPct).toBeLessThanOrEqual(100);
    expect(b.yPct + b.hPct).toBeLessThanOrEqual(100);
  });
});

it("keeps all pixels across long chapter strip boundaries", () => {
  expect(chapterStripHeights(13500)).toEqual([13500]);
  expect(chapterStripHeights(13501)).toEqual([12000, 1501]);
  expect(chapterStripHeights(48000)).toEqual([12000, 12000, 12000, 12000]);
});

import { getRecommendedRenderSizeForPanel as size } from "@/lib/studio/layout-geometry";
it("keeps splash, print and hero full size and never drops below SDXL floor", () => {
  for (const [width, height, min, max] of [[300,300,580000,620000],[420,900,750000,820000],[900,900,950000,1050000]]) {
    const r = {left:0, top:0,width,height};
    const d = size(r,1000,1000,"draft",true);
    expect(d.width * d.height).toBeGreaterThanOrEqual(min);
    expect(d.width * d.height).toBeLessThanOrEqual(max);
    expect(d.width % 64 + d.height % 64).toBe(0);
    for (const full of [size(r,1000,1000,"fast",false),size(r,1000,1000,"ultra",true),size(r,1000,1000,"fast",true,"full-bleed")]) {
      expect(full.width * full.height).toBeGreaterThanOrEqual(950000);
    }
  }
});

import { CHAPTER_FORMAT_PRESETS as presets, type ChapterFormatPreset } from "@/lib/studio/chapter-rules";
import { assembleBeatSheet, ChapterBeatSheet, lockLocation, sceneContext } from "@/lib/studio/chapter-beat-planner";
it.each(["quick_demo","webtoon_standard","manga_weekly","comic_us","manga_monthly_batched"] as ChapterFormatPreset[])("covers every page of %s and locks the setting", format => {
  const p = presets[format];
  const sheet = assembleBeatSheet(format, p.pages, "Đêm mưa trên bến cảng", [], {});
  expect(ChapterBeatSheet.safeParse(sheet).success).toBe(true);
  expect(sheet.scenes.length).toBe(p.scenes);
  expect(sheet.scenes[0].pageStart).toBe(1);
  expect(sheet.scenes.at(-1)?.pageEnd).toBe(p.pages);
  expect(sheet.estimatedPanels).toBe(format === "webtoon_standard" ? 35 : p.pages*p.panels);
  for (const scene of sheet.scenes) {
    expect(lockLocation("portrait", scene)).toContain(scene.locationAnchorEn);
    expect(sceneContext(scene, "trang trước", {key:"la bàn"})).toContain("la bàn");
  }
  sheet.scenes[1].pageStart = 1;
  expect(ChapterBeatSheet.safeParse(sheet).success).toBe(false);
});

import { chapterSingleFlight, runChapterPhases, expiredLease, emptyCheckpoint } from "@/lib/studio/chapter-execution";
it("serializes competing worker drains", async () => {
  let active = 0, peak = 0;
  const run = async () => {
    peak = Math.max(++active,peak);
    await new Promise(r=>setTimeout(r,5));
    active--;
  };
  await Promise.all([chapterSingleFlight(run),chapterSingleFlight(run)]);
  expect(peak).toBe(1);
});

it("scripts before rendering, checkpoints and resumes only missing pages", async () => {
  const cp = emptyCheckpoint();
  const events:string[] = [];
  let crash = true;
  const work = () => runChapterPhases(cp,4,{
    script: async n=>{events.push("s"+n); return {panels:[],summary:"p"+n};},
    release: async ()=>{events.push("release");},
    saveScript: async ()=>{},
    render: async n=>{
      if(n===3 && crash) throw Error("power");
      events.push("r"+n); return "id"+n;
    },
  });
  await expect(work()).rejects.toThrow("power");
  expect(cp.completedPageNumbers).toEqual([1,2]);
  expect(expiredLease(new Date(0),90001)).toBe(true);
  expect(expiredLease(new Date(0),89999)).toBe(false);
  crash = false;
  await work();
  expect(events).toEqual(["s1","s2","s3","s4","release","r1","r2","r3","r4"]);
  expect(cp.pageIds).toEqual(["id1","id2","id3","id4"]);
});

import { vi } from "vitest";
import { Production, resolvePanelSubjectConfig, sanitizeSpokenDialogue } from "@/lib/studio/chapter-production";
import { recoverChapters } from "@/lib/studio/chapter-worker";
import { prisma } from "@/lib/prisma";

it("only pauses stale scripting/rendering chapter jobs, preserving resultJson", async () => {
  const update = vi.spyOn(prisma.studioRenderJob,"updateMany").mockResolvedValue({count:1});
  try {
    const start = Date.now();
    await recoverChapters();
    const query = update.mock.calls[0][0]!;
    expect(query.where).toMatchObject({jobType:"chapter_production",status:{in:["SCRIPTING","RENDERING"]}});
    const cutoff = (query.where!.updatedAt as {lt:Date}).lt.getTime();
    expect(cutoff).toBeGreaterThanOrEqual(start-90000);
    expect(cutoff).toBeLessThanOrEqual(Date.now()-90000);
    expect(query.data.status).toBe("PAUSED");
    expect(query.data).not.toHaveProperty("resultJson");
  } finally {update.mockRestore();}
});

it("rejects unreviewed sheets, out of preset pages and hero outside scene", () => {
  const sheet=assembleBeatSheet("quick_demo",4,"Hải đăng trong sương",[],{});
  const payload={projectId:crypto.randomUUID(),chapterId:crypto.randomUUID(),formatPreset:"quick_demo",
    approved:true,beatSheet:sheet,renderMode:"draft_all",adaptiveResolution:true,artStyle:"manhwa_color",lockedCharacterIds:[]};
  expect(Production.safeParse(payload).success).toBe(true);
  expect(Production.safeParse({...payload,approved:false}).success).toBe(false);
  expect(Production.safeParse({...payload,formatPreset:"manga_weekly"}).success).toBe(false);
  sheet.scenes[0].heroSplashPage=3;
  expect(Production.safeParse(payload).success).toBe(false);
});

it("upgrades only explicitly selected pages without appending a page", async () => {
  const cp = emptyCheckpoint();
  cp.completedPageNumbers=[1,2];
  cp.pageIds=["old1","old2"];
  cp.pendingUpgrades=[2];
  const render=vi.fn(async ()=>"old2");
  const script=vi.fn();
  await runChapterPhases(cp,2,{script,render,saveScript:vi.fn(),release:vi.fn()});
  expect(render.mock.calls).toEqual([[2,true]]);
  expect(script).not.toHaveBeenCalled();
  expect(cp.pageIds).toEqual(["old1","old2"]);
  expect(cp.upgradedHeroPages).toEqual([2]);
  expect(cp.pendingUpgrades).toEqual([]);
});

import { assertPageMembership, productionBusy, assertUpgradeVersion } from "@/lib/studio/chapter-execution";
import { unloadLocalComicRenderer } from "@/lib/studio/image-gen";

it("refuses publication, deletion and merge while production is unfinished", () => {
  for (const status of ["SCRIPTING","PAUSED","QUEUED","RENDERING"]) expect(productionBusy(status)).toBe(true);
  expect(productionBusy("CANCELLED")).toBe(false);
  expect(productionBusy("COMPLETED")).toBe(false);
});

it("rejects moved or missing chapter pages and stale Ultra revisions", () => {
  expect(()=>assertPageMembership(["a","b"],["a"])).toThrow();
  expect(()=>assertPageMembership(["a","b"],["b","a"])).toThrow();
  expect(()=>assertPageMembership(["a","b"],["a","b"])).not.toThrow();
  expect(()=>assertUpgradeVersion("2026-12-01",new Date("2026-12-09"))).toThrow();
});

it("cannot fall through to local scripting after renderer refuses to release GPU",async()=>{
  vi.stubEnv("COMIC_RENDERER_WORKERS", "http://127.0.0.1:8002");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null,{status:503})));
  try {await expect(unloadLocalComicRenderer(true)).rejects.toThrow();}
  finally {vi.unstubAllGlobals(); vi.unstubAllEnvs();}
});

it("cleans narrator prefixes and markdown from panel dialogue", () => {
  expect(sanitizeSpokenDialogue('Hắn lạnh lùng đáp: "Cơn giận chỉ tạo ra tro tàn."')).toEqual({
    text: "Cơn giận chỉ tạo ra tro tàn.",
    extractedSpeaker: undefined,
  });
  expect(sanitizeSpokenDialogue('Kael hét: "**Ông lão, né ra!**"')).toEqual({
    text: "Ông lão, né ra!",
    extractedSpeaker: "Kael",
  });
});

it("binds IP-Adapter refs strictly to characters visible in each panel", () => {
  const locked = [
    { id: "c1", name: "Kael", avatarUrl: "/uploads/kael.jpg", appearancePromptEn: "1boy, spiky black hair, amber eyes" },
    { id: "c2", name: "Ông lão Hàn", avatarUrl: "/uploads/han.jpg", appearancePromptEn: "elderly man, silver hair, scarred cheek" },
  ] as any[];

  // Scenery panel -> zero avatar refs, no humans
  const scenery = resolvePanelSubjectConfig({ cast: [], shot: "wide establishing shot", sceneCategory: "scenery", prompt: "iron bridge in mist" }, locked);
  expect(scenery.referenceImageUrls).toEqual([]);
  expect(scenery.subjectCountTag).toContain("no humans");

  // Unlocked antagonist (Kren) solo -> zero avatar refs (never paste Kael onto Kren!)
  const kren = resolvePanelSubjectConfig({ cast: ["Đội trưởng Kren"], shot: "medium shot", sceneCategory: "character", prompt: "armored captain holding flame blade" }, locked);
  expect(kren.referenceImageUrls).toEqual([]);
  expect(kren.subjectCountTag).toContain("1boy, solo");

  // Elderly locked character solo -> ONLY Ông lão Hàn avatar
  const han = resolvePanelSubjectConfig({ cast: ["Ông lão Hàn"], shot: "close-up", sceneCategory: "character", prompt: "old blacksmith channeling blue-white flame" }, locked);
  expect(han.referenceImageUrls).toEqual(["/uploads/han.jpg"]);

  // 2 characters together -> 2people separation tag + lower IP scale
  const duo = resolvePanelSubjectConfig({ cast: ["Kael", "Ông lão Hàn"], shot: "wide action shot", sceneCategory: "action", prompt: "two warriors defending bridge" }, locked);
  expect(duo.referenceImageUrls).toEqual(["/uploads/kael.jpg", "/uploads/han.jpg"]);
  expect(duo.subjectCountTag).toContain("2boys, two distinct characters");
  expect(duo.ipAdapterScale).toBeLessThan(0.5);
});

it("keeps unlocked antagonists and explicit empty scenery castNames in BeatSheet", () => {
  const sheet = assembleBeatSheet("quick_demo", 4, "Trận chiến hẻm núi", ["Kael"], {
    scenes: [
      { sceneTitleVi: "C1", summaryVi: "S1", locationAnchorEn: "misty pass", castNames: [] },
      { sceneTitleVi: "C2", summaryVi: "S2", locationAnchorEn: "iron foundry", castNames: ["Đội trưởng Kren", "Ông lão Hàn"] },
      { sceneTitleVi: "C3", summaryVi: "S3", locationAnchorEn: "steel bridge", castNames: ["Kael", "Đội trưởng Kren"] },
      { sceneTitleVi: "C4", summaryVi: "S4", locationAnchorEn: "red sunset", castNames: ["Kael", "Ông lão Hàn", "Đội trưởng Kren"] },
    ],
  });
  expect(sheet.scenes[0].castNames).toEqual([]);
  expect(sheet.scenes[1].castNames).toEqual(["Đội trưởng Kren", "Ông lão Hàn"]);
});

it("strips markdown headings and bold syntax from comic bubbles in trimVietnameseCleanly", () => {
  expect(trimVietnameseCleanly("**BANG!**")).toBe("BANG!");
  expect(trimVietnameseCleanly("### TRANG 3: Sau Cơn Bão Lửa **Khung 1 (Góc máy thấp,")).toBe("");
  expect(trimVietnameseCleanly("### TRANG 3: Sau Cơn Bão Lửa\n**Khung 1 (Góc máy thấp):** Hắn bật dậy giữa mưa.")).toBe("Hắn bật dậy giữa mưa.");
});
