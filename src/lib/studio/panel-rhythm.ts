import { z } from "zod";
import { layoutFor, totalPanels, type PagePlan } from "./page-plan";

export const RhythmBeatKind = z.enum(["opening", "dialogue", "action", "climax", "ending", "unknown"]);
export type RhythmBeatKind = z.infer<typeof RhythmBeatKind>;

export const RhythmBeat = z.object({
  pageIndex: z.number().int().min(1).max(40),
  kind: RhythmBeatKind,
  dialogueTurns: z.number().int().min(0).max(12).optional(),
  actions: z.number().int().min(0).max(6).optional(),
});
export type RhythmBeat = z.infer<typeof RhythmBeat>;

export const RhythmSpec = z.object({
  version: z.literal(1),
  beats: z.array(RhythmBeat).min(1).max(40),
  budget: z.number().int().min(1).max(200),
});
export type RhythmSpec = z.infer<typeof RhythmSpec>;

const DEFAULT_COUNTS: Record<PagePlan["style"], Record<Exclude<RhythmBeatKind, "unknown">, number>> = {
  webtoon: { opening: 1, dialogue: 2, action: 3, climax: 1, ending: 1 },
  manga: { opening: 2, dialogue: 4, action: 5, climax: 1, ending: 2 },
  cinematic: { opening: 1, dialogue: 1, action: 1, climax: 1, ending: 1 },
};

const PRIORITY_REDUCE_ORDER: RhythmBeatKind[] = ["unknown", "dialogue", "action", "opening", "ending", "climax"];

export function suggestRhythm(base: PagePlan, beats: RhythmBeat[], budget: number): PagePlan {
  const beatMap = new Map<number, RhythmBeat>();
  for (const b of beats) beatMap.set(b.pageIndex, b);

  // Step 1: Compute target panelCount per page (respecting author locked pages first, never locking machine picks)
  const pages = base.pages.map((p) => {
    if (p.locked || base.style === "cinematic") return { ...p };
    const beat = beatMap.get(p.index);
    if (!beat || beat.kind === "unknown") return { ...p };
    const maxForStyle = base.style === "webtoon" ? 3 : 6;
    const count = Math.max(1, Math.min(maxForStyle, DEFAULT_COUNTS[base.style][beat.kind]));
    const layout = layoutFor(base.style, count, p.hero || beat.kind === "climax", beat.kind === "opening");
    return { ...p, panelCount: count, layout, locked: false };
  });

  // Step 2: Enforce budget by pruning unlocked pages (lowest priority first) while preserving locked pages
  const result: PagePlan = { ...base, pages };
  let guard = 0;
  while (totalPanels(result) > budget && guard < 200) {
    guard += 1;
    let reduced = false;
    for (const kind of PRIORITY_REDUCE_ORDER) {
      // Pick the unlocked page of this kind with the largest panelCount > 1
      let bestIdx = -1;
      let bestCount = 1;
      for (let i = 0; i < result.pages.length; i++) {
        const p = result.pages[i];
        if (p.locked || p.panelCount <= 1) continue;
        const bKind = beatMap.get(p.index)?.kind ?? "unknown";
        if (bKind === kind && p.panelCount > bestCount) {
          bestCount = p.panelCount;
          bestIdx = i;
        }
      }
      if (bestIdx !== -1) {
        const p = result.pages[bestIdx];
        const nextCount = p.panelCount - 1;
        const bKind = beatMap.get(p.index)?.kind ?? "unknown";
        result.pages[bestIdx] = {
          ...p,
          panelCount: nextCount,
          layout: layoutFor(result.style, nextCount, p.hero || bKind === "climax", bKind === "opening"),
        };
        reduced = true;
        break;
      }
    }
    if (!reduced) break;
  }

  return result;
}
