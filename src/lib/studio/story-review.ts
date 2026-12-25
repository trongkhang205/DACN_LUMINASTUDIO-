import { z } from "zod";
import { buildStoryCoverageLedger, computeSourceVersion, extractSourceBeats } from "./story-coverage";

export const StoryChoices = z.object({
  mode: z.enum(["fixed","flexible","open"]),
  hasSource: z.boolean(),
  omitted: z.array(z.string().regex(/^beat-\d+$/)).max(500),
  locks: z.string().max(3500),
  hooks: z.string().max(800),
  expand: z.boolean(),
});
export type StoryChoices = z.infer<typeof StoryChoices>;
export const StoryReview = StoryChoices.extend({
  source: z.string().max(120000),
  castVersion: z.string().length(64),
  revision: z.string().length(64),
});
export type StoryReview = z.infer<typeof StoryReview>;

export function castVersion(cast: {id:string;updatedAt:Date}[]) {
  return computeSourceVersion(JSON.stringify(cast.map(c=>[c.id,c.updatedAt.toISOString()]).sort()));
}

export function storyInstructions(choices: StoryChoices) {
  return [
    choices.locks && "Dữ kiện tác giả khóa, ưu tiên hơn bản tóm tắt: " + choices.locks,
    choices.mode === "open" && "Dừng tại mốc duyệt, không tự kết truyện. Nút thắt: " + choices.hooks,
    choices.expand ? "Tác giả cho phép sáng tác thêm." : "Không thêm diễn biến ngoài đề bài.",
  ].filter(Boolean).join("\n");
}

export function reviewedSource(source: string, choices: StoryChoices) {
  if (!choices.hasSource) return choices.omitted.length ? "" : source;
  const omitted = new Set(choices.omitted);
  const beats = extractSourceBeats(source);
  if (omitted.size !== choices.omitted.length || beats.length > 500 ||
      beats.filter(b=>omitted.has(b.beatId)).length !== omitted.size) return "";
  return beats.filter(b=>!omitted.has(b.beatId)).map(b=>
    source.slice(b.sourceRange!.start,b.sourceRange!.end)).join("\n");
}

export function reviewLedger(review: StoryReview,totalPages:number,pageIds:string[] = []) {
  const params = {sourceText:review.hasSource ? review.source : "",totalPages,
    lengthMode:review.mode,omittedBeatIds:review.omitted};
  const plan = buildStoryCoverageLedger(params);
  if (!pageIds.length) return plan;
  // Only complete a multi-page beat after its final planned page commits.
  const committedPages = pageIds.map((pageId,i)=>({pageId,pageIndex:i+1,
    beatIds:plan.entries.filter(e=>e.plannedPages.includes(i+1) &&
      e.plannedPages.every(p=>pageIds[p-1])).map(e=>e.beatId)}));
  return buildStoryCoverageLedger({...params,committedPages});
}

export function fitsPageBudget(choices: StoryChoices, source:string, totalPages:number) {
  if (!choices.hasSource) return true;
  const plan = buildStoryCoverageLedger({sourceText:source,totalPages,lengthMode:choices.mode,omittedBeatIds:choices.omitted});
  const sizes = Array<number>(totalPages+1).fill(0);
  for (const entry of plan.entries) for (const index of entry.plannedPages) {
    sizes[index] += entry.sourceRange!.end-entry.sourceRange!.start + Number(sizes[index]>0);
    if (sizes[index]>4500) return false;
  }
  return true;
}

export function pageSource(review:StoryReview,total:number,page:number) {
  return reviewLedger(review,total).entries.filter(e=>e.plannedPages.includes(page))
    .map(e=>review.source.slice(e.sourceRange!.start,e.sourceRange!.end)).join("\n");
}
