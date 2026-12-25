import { StoryReview } from "./story-review";
import { z } from "zod";
import { buildPlan, PagePlan, totalPanels } from "./page-plan";
import { estimateClipTokens } from "./styles";
import { CHAPTER_FORMAT_PRESETS as presets, type ChapterFormatPreset } from "./chapter-rules";

export const FormatSchema = z.enum(Object.keys(presets) as [ChapterFormatPreset, ...ChapterFormatPreset[]]);
const text = z.string().trim().min(1);
const page = z.number().int().min(1).max(40);
const scene = z.object({
  sceneIndex: page, sceneTitleVi: text.max(160), pageStart: page, pageEnd: page,
  locationAnchorEn: text.max(220).regex(/[a-zA-Z]{3}/),
  castNames: z.array(text.max(160)).max(12),
  pacingGoal: z.enum(["setup","escalation","twist","climax","cliffhanger"]),
  summaryVi: text.max(1200), keyDialogueBeatVi: z.string().max(400),
  heroSplashPage: page.nullable(),
});
export type BeatScene = z.infer<typeof scene>;
export const ChapterBeatSheet = z.object({
  chapterTitleVi: text.max(180), arcTitle: text.max(180), colorMood: text.max(180),
  totalPlannedPages: page, estimatedPanels: z.number().int().positive().max(200),
  scenes: z.array(scene).min(4).max(6),
  pagePlan: PagePlan.optional(),
  review: StoryReview.optional(),
}).refine(s => {
  const compact = s.totalPlannedPages < s.scenes.length;
  return s.scenes.every((v,i) => {
    const start = compact ? 1 + Math.floor(i*s.totalPlannedPages/s.scenes.length)
      : i === 0 ? 1 : s.scenes[i-1].pageEnd + 1;
    return v.sceneIndex === i+1 && v.pageStart === start && v.pageEnd >= start &&
      (!compact || v.pageEnd === start) &&
      (!v.heroSplashPage || (v.heroSplashPage >= start && v.heroSplashPage <= v.pageEnd));
  }) && s.scenes.at(-1)?.pageEnd === s.totalPlannedPages;
}, "Số trang không liên tục hoặc trang cao trào nằm ngoài phân cảnh.");
export type ChapterBeatSheet = z.infer<typeof ChapterBeatSheet>;

const draftScene = z.object({
  sceneTitleVi: text, summaryVi: text, keyDialogueBeatVi: z.string().optional(),
  locationAnchorEn: text, castNames: z.array(text).optional(),
});
export const BeatDraft = z.object({
  chapterTitleVi: text, arcTitle: text, colorMood: text, scenes: z.array(draftScene).min(4).max(6),
});

export function assembleBeatSheet(format: ChapterFormatPreset, pages: number, idea: string,
  cast: string[], draft: Partial<z.infer<typeof BeatDraft>>, append=false): ChapterBeatSheet {
  const p = presets[format];
  if (pages < (append ? 1 : p.min) || pages > (append ? Math.max(p.max, 15) : p.max)) {
    throw new Error("Số trang ngoài định dạng");
  }
  const n = p.scenes;
  const sentences = idea.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);
  const scenes = Array.from({ length: n }, (_, i) => {
    const d = draft.scenes?.[i];
    const pageStart = Math.floor(i * pages / n) + 1;
    const pageEnd = Math.max(pageStart, Math.floor((i+1) * pages / n));
    return {
      sceneIndex:i+1, pageStart, pageEnd,
      sceneTitleVi: (d?.sceneTitleVi || "Cảnh " + (i+1)).slice(0,160),
      locationAnchorEn: (d?.locationAnchorEn || "stone harbor, soft evening light, mist, cool blue palette").slice(0,220),
      castNames: Array.isArray(d?.castNames)
        ? Array.from(new Set(d.castNames.map(name => name.trim()).filter(Boolean))).slice(0, 12)
        : cast,
      pacingGoal: i === 0 ? "setup" : i === n-1 ? "cliffhanger" : i === n-2 ? "climax" : i === n-3 ? "twist" : "escalation",
      summaryVi: (d?.summaryVi || sentences[Math.floor(i*sentences.length/n)] || idea).slice(0,1200),
      keyDialogueBeatVi: (d?.keyDialogueBeatVi || "").slice(0,400),
      heroSplashPage: i === n-2 ? pageEnd : null,
    };
  });
  const pagePlan = buildPlan(format,{totalPlannedPages:pages,scenes});
  return ChapterBeatSheet.parse({
    chapterTitleVi: (draft.chapterTitleVi || idea).slice(0,180),
    arcTitle: (draft.arcTitle || "Hồi 1").slice(0,180), colorMood: (draft.colorMood || "Xanh đêm").slice(0,180),
    totalPlannedPages: pages, estimatedPanels:totalPanels(pagePlan),pagePlan,
    scenes,
  });
}

export function lockLocation(prompt: string, scene: BeatScene) {
  const anchor = scene.locationAnchorEn.trim();
  if (!anchor) return prompt.slice(0, 2450);
  // Reserve space for the complete location before truncating lower-priority style tags.
  const tags=anchor.toLowerCase().split(",").map(t=>t.trim());
  const core=prompt.split(",").map(t=>t.trim()).filter(tag=>{
    const key=tag.toLowerCase();
    return key && !tags.some(t=>t===key || (key.length>=8 && t.startsWith(key)));
  }).join(", ");
  const words=core.slice(0,2450-anchor.length-2).trim().split(/\s+/);
  let low=0,high=words.length;
  while (low<high) {
    const mid=Math.ceil((low+high)/2);
    if (estimateClipTokens(words.slice(0,mid).join(" ")+", "+anchor)<=165) low=mid;
    else high=mid-1;
  }
  const prefix=words.slice(0,low).join(" ").replace(/[, ]+$/,"").trim();
  return prefix ? prefix+", "+anchor : anchor;
}

export function sceneContext(scene: BeatScene, lastPageSummaryVi: string, rollingContinuityLedger: unknown) {
  return JSON.stringify({ scene, lastPageSummaryVi, rollingContinuityLedger });
}
