import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { scanAndTranslateMangaPage } from "@/lib/manga-translator";
import { MangaTranslationService } from "@/services/MangaTranslationService";
import { prisma } from "@/lib/prisma";
import { isSafeExternalUrl } from "@/lib/url-security";
import { checkRateLimit } from "@/lib/rate-limit";
import { executeMangaScanBatch } from "@/lib/manga-scan-batch-core";

export async function POST(req: NextRequest) {
  const tStart = Date.now();
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ success: false, message: "Vui lòng đăng nhập" }, { status: 401 });
    }

    const rl = checkRateLimit(`scan:${(session.user as any).id}`, 120, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, message: `Bạn thao tác quá nhanh, vui lòng thử lại sau ${rl.retryAfterSec} giây.` },
        { status: 429 }
      );
    }

    const body = await req.json();
    const userRole = Number((session.user as any)?.role || 0);
    const isAdminUser = userRole >= 1;
    const {
      imageUrl,
      sourceLang = "ja",
      targetLang = "vi",
      jobId,
      pageId,
      storyId,
      chapterId,
      pageIdx,
      qualityMode = "fast",
      forceRefresh: rawForceRefresh = false,
      prevContext = "",
      textStyle = null,
    } = body;
    const forceRefresh = isAdminUser ? Boolean(rawForceRefresh) : false;

    const normalizedTextStyle =
      textStyle && typeof textStyle === "object"
        ? {
            textColor:
              typeof textStyle.textColor === "string" && /^#[0-9a-fA-F]{3,6}$/.test(textStyle.textColor.trim())
                ? textStyle.textColor.trim()
                : undefined,
            fontScale:
              typeof textStyle.fontScale === "number" && Number.isFinite(textStyle.fontScale)
                ? Math.max(0.75, Math.min(1.35, Number(textStyle.fontScale.toFixed(2))))
                : 1,
            strokeEnabled: textStyle.strokeEnabled !== false,
          }
        : null;
    const isCustomStyle = Boolean(
      normalizedTextStyle &&
        (normalizedTextStyle.textColor ||
          normalizedTextStyle.fontScale !== 1 ||
          normalizedTextStyle.strokeEnabled === false)
    );
    if (!imageUrl || typeof imageUrl !== "string") {
      return NextResponse.json(
        { success: false, message: "Thiếu đường dẫn hình ảnh (imageUrl)" },
        { status: 400 }
      );
    }

    if (imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) {
      const ssrfCheck = await isSafeExternalUrl(imageUrl);
      if (!ssrfCheck.safe) {
        return NextResponse.json(
          { success: false, message: ssrfCheck.reason || "URL hình ảnh bị chặn vì lý do bảo mật" },
          { status: 403 }
        );
      }
    } else if (!imageUrl.startsWith("/uploads/") && !imageUrl.startsWith("/api/uploads/") && !imageUrl.startsWith("/demo/")) {
      return NextResponse.json(
        { success: false, message: "Đường dẫn hình ảnh không hợp lệ" },
        { status: 400 }
      );
    }


    let verifiedPageIdx: number | null = null;
    if (chapterId && !isCustomStyle) {
      const chapterImgs = await prisma.chapterImage.findMany({
        where:{chapterId:String(chapterId)},orderBy:{order:"asc"},select:{url:true},
      });
      const found = chapterImgs.findIndex(img => img.url === imageUrl);
      if (found >= 0) verifiedPageIdx = found;
    }
    // One implementation governs cache validity, retry and in-flight ownership for both APIs.
    const { results:[result] } = await executeMangaScanBatch({
      pages:[{imageUrl,pageIdx:verifiedPageIdx ?? (Number.isSafeInteger(pageIdx) && pageIdx >= 0 ? pageIdx : 0)}],
      storyId,chapterId,sourceLang,targetLang,qualityMode,forceRefresh,prevContext,textStyle,
      signal:req.signal,requesterId:String((session.user as any).id),
    });

    if (result.finalUrl && isAdminUser && jobId && pageId && result.bubbles.length) {
      const stored = await prisma.mangaPageResult.findFirst({
        where:{id:pageId,jobId,originalUrl:imageUrl},select:{id:true},
      });
      if(stored){
        await MangaTranslationService.updatePageBubbles(jobId,pageId,result.bubbles);
        await prisma.mangaPageResult.updateMany({
          where:{id:pageId,jobId,originalUrl:imageUrl},
          data:{inpaintedUrl:result.inpaintedUrl,finalUrl:result.finalUrl,status:"COMPLETED"},
        });
      }
    }

    // Vision-only fallback is an editable preview. It cannot certify a rendered page.
    if (result.status === "FAILED" && /^https?:/i.test(imageUrl) &&
        !/^(1|true)$/i.test(process.env.AI_LOCAL_ONLY || "") && !req.signal.aborted) {
      const preview = await scanAndTranslateMangaPage({imageUrl,sourceLang,targetLang}).catch(()=>null);
      if (preview?.success && preview.bubbles.length) {
        return NextResponse.json({...preview,success:false,status:"PARTIAL",engine:"nextjs-vision-fallback",
          elapsedMs:Date.now()-tStart,finalUrl:null,inpaintedUrl:null,
          message:"Bản xem trước chưa dàn chữ. Đang giữ ảnh gốc."});
      }
    }
    return NextResponse.json({...result,success:Boolean(result.finalUrl),sourceLang,targetLang,
      engine:"python-ai-v2.1",elapsedMs:Date.now()-tStart});
  } catch {
    if(req.signal.aborted) return NextResponse.json({success:false,message:"Đã dừng yêu cầu."},{status:499});
    return NextResponse.json({success:false,message:"Lỗi máy chủ khi quét và dịch ảnh"},{status:500});
  }
}
