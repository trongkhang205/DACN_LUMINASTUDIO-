import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { checkPromptSafety } from "@/lib/studio/styles";
import { buildCompactContextBrief } from "@/lib/studio/comic-ai";
import { CHAPTER_FORMAT_PRESETS } from "@/lib/studio/chapter-rules";
import { assembleBeatSheet, BeatDraft, FormatSchema } from "@/lib/studio/chapter-beat-planner";
import { chapterJson } from "@/lib/studio/chapter-ai";

import { fitsPageBudget, castVersion, reviewedSource, StoryChoices, storyInstructions } from "@/lib/studio/story-review";
import { randomUUID } from "node:crypto";
import { MAX_APPEND_BATCH_PAGES, pageState, planAppendBatches, revision } from "@/lib/studio/chapter-append";

const input = z.object({
  choices:StoryChoices.optional(),
  append:z.boolean().default(false), projectId:z.string().uuid(), chapterId:z.string().uuid(), formatPreset:FormatSchema,
  chapterIdeaVi:z.string().min(6).max(120000).refine(s=>s.trim().length>=6), totalPlannedPages:z.number().int().optional(),
  lockedCharacters:z.array(z.union([z.string(),z.object({id:z.string()}).transform(c=>c.id)])).max(12).default([]),
  previousChapterLedger:z.unknown().optional(), localOnly:z.boolean().default(false),
});
const fail = (message:string, status:number) => Response.json({success:false,message},{status});

export async function POST(req: Request) {
  const userId = ((await getServerSession(authOptions))?.user as { id?: string } | undefined)?.id;
  if (!userId) return fail("Hãy đăng nhập.",401);
  const data = input.safeParse(await req.json().catch(() => null));
  if (!data.success) return fail("Chọn Chap và nhập ý tưởng từ 6 ký tự.",400);
  const d = data.data;
  const source = d.choices ? reviewedSource(d.chapterIdeaVi,d.choices) : d.chapterIdeaVi;
  const instructions = d.choices ? storyInstructions(d.choices) : "";
  if (!source.trim() || !checkPromptSafety(instructions).safe)
    return fail("Kiểm tra dữ kiện và giữ ít nhất một tình tiết. Tối đa 500 tình tiết mỗi đợt.",400);
  const p = CHAPTER_FORMAT_PRESETS[d.formatPreset];
  const pages = d.totalPlannedPages ?? (d.append ? 5 : p.pages);
  if (!checkPromptSafety(d.chapterIdeaVi).safe) return fail("Kiểm tra số trang và nội dung.",400);
  if (d.append) {
    if (!Number.isInteger(pages) || pages < 1) return fail("Số trang thêm phải là số nguyên dương.",400);
    if (pages > MAX_APPEND_BATCH_PAGES) {
      const split = planAppendBatches(pages);
      return Response.json({
        success: false,
        code: "APPEND_SPLIT_REQUIRED",
        maxBatchPages: split.maxPerBatch,
        suggestedBatches: split.batches,
        message: `Đợt nối vượt giới hạn an toàn ${MAX_APPEND_BATCH_PAGES} trang/đợt. Hãy xác nhận chia thành ${split.batches.join(" + ")} trang.`,
      }, { status: 422 });
    }
  } else if (pages < p.min || pages > p.max) {
    return fail("Kiểm tra số trang và nội dung.",400);
  }
  if (d.choices && !fitsPageBudget(d.choices,d.chapterIdeaVi,pages))
    return fail("Có trang vượt 4.500 ký tự. Tách đoạn bằng dòng trắng hoặc chia đợt trước khi lập phân cảnh.",422);
  const where = {projectId:d.projectId,userId};
  const chapter = await prisma.studioComicChapter.findFirst({where:{...where,id:d.chapterId,project:{userId}}});
  if (!chapter) return fail("Không tìm thấy Chap.",404);
  const base=d.append ? await pageState(prisma,{...where,chapterId:chapter.id}) : [];
  if (d.append && (!base.length || chapter.publishedChapterId || !["DRAFT","COMPLETED"].includes(chapter.status)
    || chapter.readingMode!==p.mode)) return fail("Kiểm tra trạng thái Chap và kiểu đọc trước khi viết tiếp.",409);
  const append=d.append ? {requestId:randomUUID(),baseRevision:revision(chapter,base),baseCount:base.length,instruction:d.chapterIdeaVi} : undefined;
  if (!checkRateLimit("beats:"+userId,20,3600000).allowed) return fail("Đã đạt giới hạn lên phân cảnh.",429);
  const local = d.localOnly || process.env.AI_LOCAL_ONLY === "1" || !(process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY);
  if (local && await prisma.studioRenderJob.count({where:{jobType:"chapter_production",status:{in:["SCRIPTING","RENDERING"]}}})) {
    return fail("GPU đang sản xuất Chap. Vui lòng chờ hoặc tạm dừng hàng đợi.",409);
  }
  const cast = await prisma.studioCharacter.findMany({where:{...where,id:{in:d.lockedCharacters}},select:{id:true,name:true,alias:true,avatarUrl:true,updatedAt:true}});
  if (cast.length !== new Set(d.lockedCharacters).size) return fail("Nhân vật không thuộc tác phẩm.",400);
  const prev = d.append ? chapter : await prisma.studioComicChapter.findFirst({
    where:{...where,chapterNumber:{lt:chapter.chapterNumber}},orderBy:{chapterNumber:"desc"},
    select:{continuityLedgerJson:true},
  });
  const names = cast.map(c=>cast.some(o=>o.id!==c.id && o.name===c.name) ? c.id : c.name);
  const context = (prev?.continuityLedgerJson || "{}").slice(-1400);
  try {
    const draft = await chapterJson(BeatDraft.extend({scenes:BeatDraft.shape.scenes.length(p.scenes)}),
      `${d.append?"Viết nối ngay sau trang "+base.length+", giữ nhân vật và diễn biến đang dang dở. ":""}Lập kịch bản ${p.label}, ${pages} trang. Chỉ xuất JSON gồm chapterTitleVi, arcTitle, colorMood và scenes đúng ${p.scenes} cảnh liên tiếp từ mở đầu đến cao trào và kết mở. Mỗi cảnh gồm sceneTitleVi, summaryVi, keyDialogueBeatVi (câu thoại đắt giá riêng biệt cho từng cảnh, KHÔNG lặp lại giữa các cảnh), castNames (mảng tên các nhân vật thực sự xuất hiện trong cảnh đó — BAO GỒM cả nhân vật khóa lẫn phản diện/nhân vật phụ trong ý tưởng, không nhồi tất cả nhân vật vào mọi cảnh; để [] nếu là cảnh toàn cảnh không người), locationAnchorEn (ONLY English, 12-22 words: architecture, lighting, weather, palette). Các mục còn lại tiếng Việt. Nhân vật đã khóa mặt: ${names.join(", ")}. Trí nhớ chap trước: ${context}. Ý tưởng: ${buildCompactContextBrief(source,5500)}. ${instructions}`, d.localOnly);
    const beatSheet = assembleBeatSheet(d.formatPreset,pages,source,names,draft,d.append);
    if (d.choices) beatSheet.review = {...d.choices,source:d.chapterIdeaVi,
      castVersion:castVersion(cast),revision:revision(chapter,base)};
    if (append) {
      beatSheet.chapterTitleVi=chapter.title;
      beatSheet.colorMood=chapter.colorMood || beatSheet.colorMood;
      beatSheet.arcTitle=chapter.arcTitle || beatSheet.arcTitle;
    }
    const appendMeta = append ? { ...append, pages: beatSheet.pagePlan?.pages ?? [] } : undefined;
    return Response.json({success:true,beatSheet,append:appendMeta,roster:cast});
  } catch (error) {
    console.warn("[chapter-beats]",error instanceof Error ? error.message.slice(0,180) : "AI error");
    return fail("AI chưa trả đủ phân cảnh hợp lệ. Kiểm tra mô hình rồi thử lại.",422);
  }
}
