import { checkPromptSafety } from "@/lib/studio/styles";
import { cancelChapter } from "@/lib/studio/chapter-execution";
import { readProduction, readOperation, verifyMessage, chapterType, checkpoint, recoverChapters, startChapterWorker } from "@/lib/studio/chapter-worker";
import { z } from "zod";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const job = await prisma.studioRenderJob.findUnique({ where: { id } });
    if (!job) {
      return NextResponse.json({ success: false, message: "Không tìm thấy tác vụ vẽ." }, { status: 404 });
    }
    if (job.userId !== userId) {
      return NextResponse.json({ success: false, message: "Không có quyền truy cập tác vụ này." }, { status: 403 });
    }

    let result = null;
    try { result = job.resultJson ? JSON.parse(job.resultJson) : null; } catch { /* legacy result */ }
    return NextResponse.json({
      success: true,
      job: {
        ...job,
        result,
      },
    });
  } catch (err) {
    console.error("[API Studio Job GET] Error:", err);
    return NextResponse.json({ success: false, message: "Lỗi kiểm tra trạng thái job." }, { status: 500 });
  }
}

class JobConflict extends Error {}

const actionSchema = z.object({
  review:z.object({
    token:z.string().uuid(),
    pages:z.array(z.object({
      summary:z.string().trim().min(1).max(400),
      panels:z.array(z.object({prompt:z.string().trim().min(12).max(520),dialogue:z.string().max(120),speaker:z.string().max(160).optional()})).min(1).max(6),
    })).min(1).max(40),
  }).optional(),
  action:z.enum(["pause","resume","cancel","upgrade_hero_pages"]),
  pageNumbers:z.array(z.number().int().positive().max(40)).min(1).max(40).optional(),
});

export async function PATCH(req:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const userId = ((await getServerSession(authOptions))?.user as {id?:string})?.id;
  if (!userId) return NextResponse.json({success:false},{status:401});
  const {id} = await params;
  const body = actionSchema.safeParse(await req.json().catch(()=>null));
  if (!body.success) return NextResponse.json({success:false},{status:400});
  await recoverChapters();
  const job = await prisma.studioRenderJob.findFirst({where:{id,userId,jobType:chapterType}});
  if (!job) return NextResponse.json({success:false},{status:404});
  const d = readProduction(job);
  if (!d) return NextResponse.json({success:false,code:"CHECKPOINT_INCOMPLETE",message:verifyMessage},{status:409});
  const cp = checkpoint(job);
  const action = body.data.action;
  const allowed = {
    pause:["QUEUED","SCRIPTING","RENDERING"], resume:["PAUSED"],
    cancel:["QUEUED","SCRIPTING","RENDERING","PAUSED"], upgrade_hero_pages:["COMPLETED"],
  };
  const conflict = () => NextResponse.json({success:false,code:"JOB_CONFLICT",message:"Trạng thái hoặc trang đã thay đổi."},{status:409});
  if (!allowed[action].includes(job.status)) return conflict();
  const version = {id,userId,status:job.status,updatedAt:job.updatedAt,resultJson:job.resultJson};
  if (!job.projectId || job.projectId !== d.projectId) return conflict();
  if (action !== "upgrade_hero_pages" && !readOperation(job)) {
    await prisma.studioRenderJob.updateMany({where:version,data:{status:"PAUSED",stageMessage:verifyMessage}});
    return NextResponse.json({success:false,code:"CHECKPOINT_INCOMPLETE",message:verifyMessage},{status:409});
  }
  if (action==="resume" && (cp.reviewToken || body.data.review)) {
    const review=body.data.review;
    if (!review || review.token!==cp.reviewToken || !d.beatSheet.review || cp.pageIds.length ||
        cp.staged || review.pages.length!==d.beatSheet.totalPlannedPages)
      return NextResponse.json({success:false,message:"Hãy mở hàng đợi và duyệt phiên kịch bản mới nhất."},{status:409});
    if (!checkPromptSafety(JSON.stringify(review.pages)).safe)
      return NextResponse.json({success:false,message:"Kiểm tra lại nội dung kịch bản."},{status:400});
    for (const [i,page] of review.pages.entries()) {
      const script=cp.scriptsByPage[i+1];
      if (!script || page.panels.length!==script.panels.length) return conflict();
      script.summary=page.summary;
      for (const [k,panel] of page.panels.entries()) {
        const target=script.panels[k];
        if (target.needsCorrection) {
          if (panel.speaker==="__caption") {
            target.speaker=undefined;
            target.bubbleType="box";
          } else if (panel.speaker && target.speakerChoices?.includes(panel.speaker)) {
            target.speaker=panel.speaker;
            if (target.bubbleType==="box") target.bubbleType="oval";
          } else if (panel.dialogue.trim()) return conflict();
          delete target.needsCorrection;
          delete target.speakerChoices;
        }
        if (panel.dialogue.trim() && !target.speaker && target.bubbleType!=="box") return conflict();
        target.prompt=panel.prompt;
        target.dialogue=panel.dialogue;
      }
    }
    cp.rollingLedger=[...cp.rollingLedger.slice(0,-review.pages.length),...review.pages.map(p=>p.summary)];
    cp.authorReviewed=true;
    delete cp.reviewToken;
  }
  if (action==="upgrade_hero_pages") {
    if (!job.projectId || !await prisma.studioComicChapter.findFirst({
      where:{id:d.chapterId,userId,projectId:job.projectId,publishedChapterId:null,status:"COMPLETED"},
      select:{id:true},
    })) return conflict();
    // A legacy completed job may lack operation, but its page data must still validate.
    let raw;
    try { raw = JSON.parse(job.resultJson || "{}"); } catch { return conflict(); }
    if (!Array.isArray(raw?.pendingUpgrades) || raw.pendingUpgrades.length ||
        !readOperation({...job,resultJson:JSON.stringify({...raw,operation:"upgrade",previousChapterStatus:"COMPLETED"})})) return conflict();
    cp.operation = "upgrade";
    cp.previousChapterStatus = "COMPLETED";
    cp.lease = "";
    const targets = body.data.pageNumbers ?? cp.heroPageNumbers;
    if (!Array.isArray(targets) || targets.some(n=>!cp.completedPageNumbers.includes(n))) return conflict();
    if (cp.batch && targets.some(n=>{
      const pid=cp.pageIds[cp.completedPageNumbers.indexOf(n)];
      return !pid || cp.batch!.base.some(bp=>bp.id===pid);
    })) return conflict();
    cp.pendingUpgrades = [...new Set(targets)].filter(n=>!cp.upgradedHeroPages.includes(n));
    if (!cp.pendingUpgrades.length || !readOperation({...job,resultJson:JSON.stringify(cp)})) return conflict();
  }
  const cancelled = action === "cancel" ? cancelChapter(cp, d.beatSheet.totalPlannedPages) : null;
  const status = cancelled?.status ?? (action === "pause" ? "PAUSED" : "QUEUED");
  const message = status === "COMPLETED" ? "Đã dừng nâng nét · giữ trang đã lưu"
    : status === "CANCELLED" ? "Đã hủy · giữ trang để biên tập"
    : status === "PAUSED" ? "Đã tạm dừng" : "Đang chờ GPU";
  const changed = await prisma.$transaction(async tx=>{
    if (cancelled && !await tx.studioComicChapter.findFirst({
      where:{id:d.chapterId,userId,projectId:d.projectId},select:{id:true},
    })) {
      // A legacy merge may already have removed this chapter. Retire only the orphaned job.
      const retired=await tx.studioRenderJob.updateMany({where:version,data:{
        status:"CANCELLED",stageMessage:"Đã hủy tác vụ vì Chap không còn trong dự án.",
        resultJson:JSON.stringify(cancelled.checkpoint),
      }});
      return retired.count ? "CANCELLED" : null;
    }
    const row = await tx.studioRenderJob.updateMany({
      where:version,
      data:{status,stageMessage:message, resultJson:JSON.stringify(cancelled?.checkpoint ?? cp),
        ...(cancelled || action==="resume" ? {errorMessage:null} : {}), ...(status==="COMPLETED" ? {progressPct:100} : {})},
    });
    if (!row.count) return false;
    if (cancelled || action==="upgrade_hero_pages") {
      const chapter = await tx.studioComicChapter.updateMany({
        where:{id:d.chapterId,userId,projectId:d.projectId,publishedChapterId:null,
          ...(action==="upgrade_hero_pages" ? {status:"COMPLETED"} : {})},
        data:{
          status:cancelled?.chapterStatus ?? "COMPLETED",
          ...(cancelled && d.append ? { plannedPages: Math.max(1, d.append.baseCount + cp.pageIds.length) } : {}),
        },
      });
      if (!chapter.count) throw new JobConflict();
    }
    return status;
  }).catch(err=>{ if (err instanceof JobConflict) return false; throw err; });
  if (!changed) return conflict();
  startChapterWorker();
  return NextResponse.json({success:true,status:changed});
}
