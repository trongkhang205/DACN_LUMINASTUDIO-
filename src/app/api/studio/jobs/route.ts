import { readOperation, chapterType, checkpoint, readProduction, verifyMessage, startChapterWorker } from "@/lib/studio/chapter-worker";
import { Production } from "@/lib/studio/chapter-production";
import { pendingStatuses } from "@/lib/studio/chapter-execution";
import { enqueueChapter } from "@/lib/studio/chapter-worker";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const CreateJobSchema = z.object({
  projectId: z.string().optional().nullable(),
  jobType: z
    .enum(["one_prompt_comic", "novel_to_comic", "character", "audio_visual", "chapter_production"])
    .default("one_prompt_comic"),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const summary = new URL(req.url).searchParams.has("chapters");
    const history = await prisma.studioRenderJob.findMany({
      where:summary ? {userId,jobType:chapterType,projectId:{not:null},status:{in:["COMPLETED","CANCELLED"]}} : {userId},
      orderBy:{createdAt:"desc"}, take:20,
    });
    const jobs = summary ? [...await prisma.studioRenderJob.findMany({
      where:{userId,jobType:chapterType,status:{in:pendingStatuses}},orderBy:{createdAt:"asc"},
    }), ...history] : history;
    const queue = await prisma.studioRenderJob.findMany({
      where:{jobType:chapterType,status:{in:["SCRIPTING","RENDERING","QUEUED"]}},
      orderBy:[{createdAt:"asc"},{id:"asc"}],select:{id:true,status:true},
    });
    queue.sort((a,b)=>Number(a.status==="QUEUED")-Number(b.status==="QUEUED"));
    const result = jobs.filter(j=>!summary || j.jobType===chapterType).map(j=>{
      if (j.jobType!==chapterType) return j;
      const cp = checkpoint(j);
      const payload = readProduction(j);
      if (!payload) return {id:j.id,projectId:j.projectId,status:j.status,title:"Chap cần kiểm tra",
        stageMessage:verifyMessage,progressPct:j.progressPct,operation:null,pageIds:[],total:0,upgraded:[],queuePosition:0};
      return {
        ...(summary ? {id:j.id,projectId:j.projectId,status:j.status,stageMessage:j.stageMessage,
          errorMessage:j.errorMessage,progressPct:j.progressPct} : j),
        baseCount:payload.append?.baseCount ?? 0,chapterId:payload.chapterId,title:payload.beatSheet.chapterTitleVi,total:payload.beatSheet.totalPlannedPages,
        operation:readOperation(j), pageIds:cp.pageIds,upgraded:cp.upgradedHeroPages,temperature:cp.gpuTempC,
        reviewToken:j.status==="PAUSED" ? cp.reviewToken : undefined,
        cancelledRemainder:cp.cancelledRemainder ?? null,
        queuePosition:queue.findIndex(q=>q.id===j.id)+1,
      };
    });
    return NextResponse.json({success:true,jobs:result});
  } catch (err) {
    console.error("[API Studio Jobs GET] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể tải danh sách hàng đợi." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const parsed = CreateJobSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Thông tin job không hợp lệ." }, { status: 400 });
    }

    if (parsed.data.jobType === chapterType) {
      const data = Production.safeParse(parsed.data.payload);
      if (!data.success || (parsed.data.projectId && parsed.data.projectId!==data.data.projectId)) {
        return NextResponse.json({success:false,message:"Hãy duyệt Beat Sheet hợp lệ."},{status:400});
      }
      const created = await enqueueChapter(userId,data.data);
      if (!created) return NextResponse.json({success:false,message:data.data.append?"Chap đã thay đổi hoặc đang có đợt khác. Hãy tải lại và duyệt lại phần nối.":"Cần Chap nháp trống và nhân vật thuộc tác phẩm."},{status:409});
      startChapterWorker();
      return NextResponse.json({success:true,job:created},{status:201});
    }
    if (parsed.data.projectId) {
      const owned = await prisma.studioProject.findFirst({
        where: { id: parsed.data.projectId, userId },
        select: { id: true },
      });
      if (!owned) {
        return NextResponse.json({ success: false, message: "Bạn không sở hữu tác phẩm này." }, { status: 403 });
      }
    }
    const job = await prisma.studioRenderJob.create({
      data: {
        userId,
        projectId: parsed.data.projectId || null,
        jobType: parsed.data.jobType,
        status: "QUEUED",
        progressPct: 0,
        stageMessage: "Đang xếp hàng đợi xử lý GPU...",
        payloadJson: JSON.stringify(parsed.data.payload),
      },
    });

    return NextResponse.json({ success: true, job }, { status: 201 });
  } catch (err) {
    console.error("[API Studio Jobs POST] Error:", err);
    return NextResponse.json({ success: false, message: "Không thể tạo job vẽ." }, { status: 500 });
  }
}
