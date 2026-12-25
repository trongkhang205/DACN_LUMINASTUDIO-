import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { acquireUserSlot } from "@/lib/concurrency-guard";
import { generateStudioImage } from "@/lib/studio/image-gen";
import {
  buildNegativePrompt,
  checkPromptSafety,
  classifySceneCategory,
  compileAnimePrompt,
  detectGenderHint,
  extractBreathingCombatTags,
  extractVisualEffectTags,
} from "@/lib/studio/styles";
import { placeBubblesAvoidingFaces } from "@/lib/studio/bubble-placer";
import { computePanelLayout, getRecommendedRenderSizeForPanel } from "@/lib/studio/layout-geometry";
import { z } from "zod";

const RenderPanelSchema = z.object({
  imagePromptEn: z.string().trim().min(5).max(1600),
  negativePromptEn: z.string().max(1000).optional(),
  sceneType: z
    .enum(["character", "combat", "object", "phenomenon", "scenery", "creature"])
    .optional(),
  subjectCountTag: z.string().max(80).optional(),
  cameraShot: z.string().max(140).optional(),
  combatPhase: z.enum(["inhale", "motion", "impact", "exhale"]).nullable().optional(),
  facingDirection: z.enum(["left", "right", "front", "none"]).optional(),
  propAnchorEn: z.string().max(180).optional(),
  lightingAnchorEn: z.string().max(220).optional(),
  sceneDescriptionVi: z.string().max(600).optional(),
  artStyle: z.string().default("manhwa_color"),
  quality: z.enum(["draft", "fast", "ultra"]).default("fast"),
  adaptiveResolution: z.boolean().default(true),
  layoutTemplate: z.string().max(48).optional(),
  panelCount: z.number().int().min(1).max(8).optional(),
  panelIndex: z.number().int().min(0).max(7).default(0),
  aspectRatio: z.enum(["3:4", "4:3", "1:1", "16:9", "9:16"]).catch("3:4"),
  environmentAnchorEn: z.string().max(260).optional(),
  seed: z.number().int().min(1).max(2_147_000_000).optional(),
  referenceImageUrl: z.string().optional().nullable(),
  referenceImageUrls: z.array(z.string()).max(2).optional(),
  ipAdapterScale: z.number().min(0.0).max(0.9).optional(),
  refineSourceImageUrl: z.string().max(1000).optional().nullable(),
  refineStrength: z.number().min(0.15).max(0.65).optional(),
  unloadAfter: z.boolean().optional().default(false),
  bubbles: z
    .array(
      z.object({
        id: z.string(),
        speaker: z.string().optional(),
        text: z.string(),
        shape: z.enum(["oval", "cloud", "shout", "whisper", "caption", "sfx"]).catch("oval"),
        speakerSide: z.enum(["left", "right", "center"]).optional(),
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
      })
    )
    .optional(),
});

/**
 * [V35-G4] Tính cường độ khóa mặt IP-Adapter động theo cỡ khung & loại cảnh trên Animagine XL 4.0:
 * - Cận cảnh: 0.52 | Trung cảnh: 0.42 | Giao tranh: 0.34 (0.30 nếu dị tượng cực lớn) | Toàn cảnh có người: 0.26 | Cảnh vật: 0.0
 */
function resolveDynamicIpScale(opts: {
  sceneCategory: string;
  cameraShot?: string;
  promptEn: string;
  hasMajorEffect: boolean;
  explicitScale?: number;
  sceneryOnly: boolean;
}): number {
  if (opts.sceneryOnly) return 0.0;
  if (typeof opts.explicitScale === "number") return opts.explicitScale;
  const shot = `${opts.cameraShot || ""} ${opts.promptEn}`.toLowerCase();
  if (/\b(extreme close-up|close-up|closeup|portrait|face focus)\b/.test(shot)) {
    return 0.52;
  }
  if (/\b(wide shot|establishing|full body|long shot|extreme wide)\b/.test(shot)) {
    return opts.sceneCategory === "combat" ? 0.28 : 0.26;
  }
  if (opts.sceneCategory === "combat") {
    return opts.hasMajorEffect ? 0.30 : 0.34;
  }
  if (opts.hasMajorEffect) {
    return 0.30;
  }
  return 0.42;
}

const RATIO_DIMENSIONS: Record<string, { w: number; h: number }> = {
  "3:4": { w: 768, h: 1024 },
  "4:3": { w: 1024, h: 768 },
  "1:1": { w: 896, h: 896 },
  "16:9": { w: 1024, h: 576 },
  "9:16": { w: 640, h: 1088 },
};

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { id?: string; role?: number } | undefined;
    if (!user?.id) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để vẽ khung truyện tranh." },
        { status: 401 }
      );
    }

    if ((user.role || 0) < 1) {
      const rl = checkRateLimit(`studio-panel:${user.id}`, 60, 3_600_000);
      if (!rl.allowed) {
        return NextResponse.json(
          {
            success: false,
            message: `Bạn đã dùng hết hạn mức vẽ ảnh giờ này. Vui lòng thử lại sau ${Math.ceil(rl.retryAfterSec / 60)} phút.`,
          },
          { status: 429 }
        );
      }
    }

    const parsed = RenderPanelSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Thông số vẽ khung tranh chưa hợp lệ." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const safety = checkPromptSafety(body.imagePromptEn);
    if (!safety.safe) {
      return NextResponse.json(
        { success: false, message: safety.reason || "Nội dung không hợp lệ." },
        { status: 400 }
      );
    }
    const dims = RATIO_DIMENSIONS[body.aspectRatio] || RATIO_DIMENSIONS["3:4"];
    const layout = computePanelLayout(body.panelCount ?? 1, body.layoutTemplate || "single");
    const rect = layout.rects[body.panelIndex];
    if (!rect) return NextResponse.json({ success: false, message: "Sai vị trí khung." }, { status: 400 });
    const impact = body.layoutTemplate === "manga_impact_splash" && body.panelIndex === layout.rects.length - 1;
    const size = getRecommendedRenderSizeForPanel(
      body.panelCount ? rect : { width: dims.w, height: dims.h },
      layout.pageW, layout.pageH, body.quality, body.adaptiveResolution && !!body.panelCount,
      impact ? "splash" : body.cameraShot
    );
    const visualFx = extractVisualEffectTags(body.sceneDescriptionVi, body.imagePromptEn);
    const sceneCategory = classifySceneCategory(
      `${body.imagePromptEn} ${body.sceneDescriptionVi || ""}`,
      undefined,
      body.sceneType
    );
    const sceneryOnly =
      sceneCategory === "object" ||
      sceneCategory === "phenomenon" ||
      sceneCategory === "creature" ||
      sceneCategory === "scenery";
    const gender = sceneryOnly ? "neutral" : detectGenderHint(`${body.imagePromptEn} ${body.sceneDescriptionVi || ""}`);
    const breathingTags = extractBreathingCombatTags(
      body.sceneDescriptionVi,
      body.imagePromptEn,
      body.combatPhase || null
    );
    const finalPrompt = compileAnimePrompt(
      body.imagePromptEn,
      body.artStyle,
      body.cameraShot || undefined,
      gender,
      sceneCategory,
      body.subjectCountTag || undefined,
      body.environmentAnchorEn,
      visualFx.tags,
      {
        facingDirection: body.facingDirection || "none",
        combatPhase: body.combatPhase || null,
        propAnchorEn: body.propAnchorEn,
        lightingAnchorEn: body.lightingAnchorEn,
        breathingTags,
        maxClipTokens: 145,
      }
    );
    const finalNeg =
      body.negativePromptEn || buildNegativePrompt(body.artStyle, gender, sceneCategory);
    const resolvedIpScale = resolveDynamicIpScale({
      sceneCategory,
      cameraShot: body.cameraShot,
      promptEn: body.imagePromptEn,
      hasMajorEffect: visualFx.hasMajorEffect,
      explicitScale: body.ipAdapterScale,
      sceneryOnly,
    });

    // [V36-Tuned] 3 nấc chuẩn Animagine XL 4.0 + DPM++ 2M SDE Karras (đã đo kiểm trực quan từng nấc hội tụ mặt sắc nét!):
    // - draft: 12 bước (640x832, ~9s) | fast: 16 bước (768x1024, ~14s) | ultra: 22 bước + Safe 8GB Face Refine (~18s)
    // - refineSourceImageUrl: 20 bước × strength=0.38 (= 7 bước khử nhiễu thực tế + Safe 8GB Face Refine, ~11s giữ nguyên bố cục)
    const adaptiveSteps = body.refineSourceImageUrl
      ? 20
      : body.quality === "draft"
      ? 12
      : body.quality === "fast"
      ? 16
      : 22;
    const enableFaceDetailer = sceneCategory === "character" || sceneCategory === "combat";

    const slot = acquireUserSlot("studio-render", user.id, 1, 180_000);
    if (!slot.allowed) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Bạn đang có 1 khung tranh đang vẽ trên GPU. Vui lòng đợi khung hiện tại hoàn tất (~5 giây) để tránh nghẽn máy.",
        },
        { status: 429 }
      );
    }

    try {
      const result = await generateStudioImage({
        prompt: finalPrompt,
        negativePrompt: finalNeg,
        ...size,
        quality: body.quality,
        steps: adaptiveSteps,
        sceneCategory,
        enableFaceDetailer,
        seed: body.seed,
        userId: user.id,
        prefix: "panel",
        // Không dùng IP-Adapter trên khung vật thể/hiện tượng/phong cảnh/quái vật để không sao chép mặt người!
        referenceImageUrl: sceneryOnly ? null : body.referenceImageUrl,
        referenceImageUrls: sceneryOnly ? [] : body.referenceImageUrls,
        ipAdapterScale: resolvedIpScale,
        refineSourceImageUrl: body.refineSourceImageUrl || null,
        refineStrength: body.refineStrength,
        unloadAfter: body.unloadAfter,
      });

      // Tự động đặt bóng thoại vào vùng trống né 100% khuôn mặt Anime đã quét bởi ONNX!
      const placedBubbles =
        body.bubbles && body.bubbles.length > 0
          ? placeBubblesAvoidingFaces(body.bubbles, result.faces)
          : undefined;

      return NextResponse.json({
        success: true,
        panelImage: result,
        placedBubbles,
      });
    } finally {
      slot.release();
    }
  } catch (err) {
    console.error("[API Studio Render Panel] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Không thể vẽ khung tranh lúc này.",
      },
      { status: 500 }
    );
  }
}
