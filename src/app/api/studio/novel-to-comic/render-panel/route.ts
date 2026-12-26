import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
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
import { enforceSdxlFloor } from "@/lib/studio/panel-quality";
import { planShot, type ShotSceneType } from "@/lib/studio/panel-direction";
import { inspectPanel } from "@/lib/studio/panel-review";
import { type CharacterTimelineLedger, type ResolvedCharacterState } from "@/lib/studio/character-state";
import { buildServerProjectLedger, resolveSceneContinuity, type ServerProjectLedgerData } from "@/lib/studio/scene-continuity";
import { buildFramePlan } from "@/lib/studio/frame-plan";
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
  panelNumber: z.number().int().min(1).max(64).optional(),
  aspectRatio: z.enum(["3:4", "4:3", "1:1", "16:9", "9:16"]).catch("3:4"),
  environmentAnchorEn: z.string().max(260).optional(),
  seed: z.number().int().min(1).max(2_147_000_000).optional(),
  referenceImageUrl: z.string().optional().nullable(),
  referenceImageUrls: z.array(z.string()).max(2).optional(),
  ipAdapterScale: z.number().min(0.0).max(0.9).optional(),
  refineSourceImageUrl: z.string().max(1000).optional().nullable(),
  refineStrength: z.number().min(0.15).max(0.65).optional(),
  unloadAfter: z.boolean().optional().default(false),
  visibleCharacterIds: z.array(z.string()).max(6).optional(),
  offscreenCharacterIds: z.array(z.string()).max(6).optional(),
  isContactInteraction: z.boolean().optional(),
  projectId: z.string().uuid().optional(),
  chapterId: z.string().uuid().optional(),
  traceId: z.string().max(120).optional(),
  eventId: z.string().max(120).nullable().optional(),
  timelineVersion: z.number().int().min(1).nullable().optional(),
  characterLedger: z.any().optional(),
  previousPanelHash: z.string().max(128).optional().nullable(),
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
 * [V43.3] Tính cường độ khóa mặt IP-Adapter động chống cứng dáng trên Animagine XL 4.0:
 * - Cận cảnh: 0.50 | Trung cảnh: 0.38 | Giao tranh: 0.24 (0.20 nếu dị tượng lớn) | Toàn cảnh có người: 0.20 | Cảnh vật: 0.0
 * Giảm nhẹ IP-Adapter ở cảnh giao tranh & toàn cảnh để ảnh chân dung mẫu KHÔNG kéo nhân vật về dáng đứng thẳng mặt!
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
    return 0.50;
  }
  if (/\b(wide shot|establishing|full body|long shot|extreme wide)\b/.test(shot)) {
    return 0.20;
  }
  if (opts.sceneCategory === "combat") {
    return opts.hasMajorEffect ? 0.20 : 0.24;
  }
  if (opts.hasMajorEffect) {
    return 0.24;
  }
  return 0.38;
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
    const rawSize = getRecommendedRenderSizeForPanel(
      body.panelCount ? rect : { width: dims.w, height: dims.h },
      layout.pageW, layout.pageH, body.quality, body.adaptiveResolution && !!body.panelCount,
      impact ? "splash" : body.cameraShot
    );
    // [V43-G15] Cưỡng chế sàn SDXL >= 520.000 px sau căn bội số 64 trên mọi khung tranh
    const floored = enforceSdxlFloor(rawSize.width, rawSize.height);
    const size = { width: floored.width, height: floored.height };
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

    // [V43.1 R11-R13] Nạp characterLedger & timeline ĐÁNG TIN CẬY TỪ SERVER DB theo projectId (kiểm quyền chủ sở hữu!),
    // xác thực chapterId, timelineVersion, characterId, eventId & stateAt TRƯỚC KHI CẤP GPU!
    const traceId = body.traceId || `rp_${crypto.randomBytes(6).toString("hex")}`;
    let serverLedgerData: ServerProjectLedgerData | null = null;
    let ledgerSource: "server_db" | "explicit" | "none" = "none";

    if (body.projectId) {
      const project = await prisma.studioProject.findUnique({
        where: { id: body.projectId },
        include: {
          characters: { orderBy: { createdAt: "asc" } },
          comicChapters: { orderBy: { chapterNumber: "asc" } },
        },
      });
      if (!project) {
        return NextResponse.json({ success: false, traceId, code: "PROJECT_NOT_FOUND", message: "Không tìm thấy dự án Studio." }, { status: 404 });
      }
      if (project.userId !== user.id && (user.role || 0) < 1) {
        return NextResponse.json({ success: false, traceId, code: "FORBIDDEN", message: "Không có quyền truy cập dự án này." }, { status: 403 });
      }
      serverLedgerData = buildServerProjectLedger({
        characters: project.characters,
        comicChapters: project.comicChapters,
      });
      ledgerSource = "server_db";
    } else if (body.characterLedger) {
      const explicit = body.characterLedger as CharacterTimelineLedger;
      const chars = explicit.characters || {};
      const events = Array.isArray(explicit.events) ? explicit.events : [];
      serverLedgerData = {
        ledger: {
          timelineVersion: explicit.timelineVersion ?? 1,
          characters: chars,
          events,
        },
        serverTimelineVersion: explicit.timelineVersion ?? 1,
        hasLedgerEvents: events.length > 0,
        chapterIds: new Set<string>(),
        chapterNumberById: new Map<string, number>(),
        chapterIdByEventId: new Map<string, string>(),
        panelEventMap: new Map<string, string>(),
        chapterEventIds: new Map<string, string[]>(),
        avatarUrlByCharId: new Map<string, string>(
          Object.values(chars)
            .filter((c) => c.referenceIds?.[0])
            .map((c) => [c.id, c.referenceIds[0]])
        ),
        duplicateAliases: [],
      };
      ledgerSource = "explicit";
    }

    let resolvedStates: Record<string, ResolvedCharacterState> = {};
    let resolutionMode: "timeline_state_at" | "legacy_baseline" | "no_visible_characters" | "untracked" = "untracked";
    let effectiveEventId: string | null = body.eventId ?? null;
    let effectiveTimelineVersion = body.timelineVersion ?? 1;
    const continuityWarnings: string[] = [];

    if (serverLedgerData) {
      const continuity = resolveSceneContinuity({
        serverData: serverLedgerData,
        chapterId: body.chapterId ?? null,
        eventId: body.eventId ?? null,
        panelNumber: body.panelNumber ?? body.panelIndex + 1,
        requestedTimelineVersion: body.timelineVersion ?? null,
        visibleCharacterIds: body.visibleCharacterIds ?? [],
        offscreenCharacterIds: body.offscreenCharacterIds ?? [],
      });
      if (!continuity.ok) {
        return NextResponse.json(
          {
            success: false,
            traceId,
            code: continuity.code,
            message: continuity.message,
            serverTimelineVersion: continuity.serverTimelineVersion,
          },
          { status: continuity.httpStatus }
        );
      }
      resolvedStates = continuity.resolvedStates;
      resolutionMode = continuity.resolutionMode;
      effectiveEventId = continuity.effectiveEventId;
      effectiveTimelineVersion = continuity.effectiveTimelineVersion;
      continuityWarnings.push(...continuity.warnings);
    }

    const framePlan =
      body.visibleCharacterIds !== undefined || body.offscreenCharacterIds !== undefined
        ? buildFramePlan(
            {
              id: `panel-${body.panelNumber ?? body.panelIndex + 1}`,
              sourceIds: [effectiveEventId || `panel-${body.panelNumber ?? body.panelIndex + 1}`],
              eventId: effectiveEventId || `panel-${body.panelNumber ?? body.panelIndex + 1}`,
              locationId: "scene_location",
              locationEn: body.environmentAnchorEn || "",
              camera: body.cameraShot || "medium shot",
              action: body.imagePromptEn,
              sceneKind: sceneryOnly
                ? sceneCategory === "scenery"
                  ? "scenery"
                  : "object"
                : body.isContactInteraction
                ? "interaction"
                : sceneCategory === "combat"
                ? "combat"
                : "character",
              visibleIds: body.visibleCharacterIds ?? [],
              offscreenIds: body.offscreenCharacterIds ?? [],
              isContactInteraction: body.isContactInteraction,
              aspectRatio: body.aspectRatio,
              quality: body.quality,
              revision: effectiveTimelineVersion,
            },
            resolvedStates
          )
        : null;

    const shotSceneType: ShotSceneType = sceneryOnly
      ? sceneCategory === "scenery"
        ? "wide_scenery_vehicle"
        : "object_scenery"
      : body.isContactInteraction && (body.visibleCharacterIds?.length ?? 0) >= 2
      ? "two_person_contact"
      : (body.visibleCharacterIds?.length ?? 0) >= 2
      ? "two_person_dialogue"
      : "character_solo";

    const shotDecision = planShot({
      sceneType: shotSceneType,
      shotScale: /wide|establishing/i.test(body.cameraShot || "")
        ? "wide"
        : /close/i.test(body.cameraShot || "")
        ? "close_up"
        : "medium",
      visibleCharacterIds: framePlan ? framePlan.visibleIds : sceneryOnly ? [] : (body.visibleCharacterIds?.length ? body.visibleCharacterIds : ["subject_1"]),
      speakerCharacterId: body.offscreenCharacterIds?.[0] ?? null,
      interaction: body.isContactInteraction ? "hug" : "none",
      basePromptEn: framePlan ? framePlan.promptEn : body.imagePromptEn,
    });

    const effectiveNoHuman = sceneryOnly || shotDecision.sceneCategory === "object" || shotDecision.sceneCategory === "landscape";
    const effectiveInputPrompt = effectiveNoHuman || body.isContactInteraction || framePlan ? shotDecision.directedPromptEn : body.imagePromptEn;
    const gender = effectiveNoHuman ? "neutral" : detectGenderHint(`${effectiveInputPrompt} ${body.sceneDescriptionVi || ""}`);
    const breathingTags = extractBreathingCombatTags(
      body.sceneDescriptionVi,
      effectiveInputPrompt,
      body.combatPhase || null
    );
    const finalPrompt = compileAnimePrompt(
      effectiveInputPrompt,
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
    const rawIpScale = effectiveNoHuman
      ? 0
      : resolveDynamicIpScale({
          sceneCategory,
          cameraShot: body.cameraShot,
          promptEn: effectiveInputPrompt,
          hasMajorEffect: visualFx.hasMajorEffect,
          explicitScale: body.ipAdapterScale,
          sceneryOnly: effectiveNoHuman,
        });
    // [V43.1 D2 Fix] Cap 2-char regional IP-Adapter scale <= 0.26 so portrait refs never collapse a 2-person action frame into a solo face!
    const resolvedIpScale =
      !effectiveNoHuman && (body.visibleCharacterIds?.length ?? 0) >= 2 && shotDecision.allowRegionalSplit
        ? Math.min(rawIpScale, 0.26)
        : rawIpScale;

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
      const serverRefsForVisible =
        ledgerSource === "server_db" && serverLedgerData && Array.isArray(body.visibleCharacterIds) && body.visibleCharacterIds.length > 0
          ? body.visibleCharacterIds
              .filter((cid) => !(body.offscreenCharacterIds || []).includes(cid))
              .map((cid) => resolvedStates[cid]?.referenceIds?.[0] || serverLedgerData?.avatarUrlByCharId.get(cid))
              .filter((u): u is string => Boolean(u))
              .slice(0, 2)
          : [];
      const effectiveRefs = effectiveNoHuman
        ? []
        : serverRefsForVisible.length > 0
        ? serverRefsForVisible
        : body.referenceImageUrls || [];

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
        // Không dùng IP-Adapter trên khung vật thể/hiện tượng/phong cảnh/quái vật hoặc khi chỉ có thoại radio ngoài khung!
        referenceImageUrl: effectiveNoHuman ? null : effectiveRefs.length > 0 ? null : body.referenceImageUrl,
        referenceImageUrls: effectiveRefs,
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

      // [V43.1-R13] Hậu kiểm khung tranh thực tế qua inspectPanel() trước khi trả về UI
      const panelReview = inspectPanel({
        panelIndex: body.panelIndex,
        imageUrl: result.imageUrl,
        width: size.width,
        height: size.height,
        previousPanelHash: body.previousPanelHash ?? null,
        sceneCategory: shotDecision.sceneCategory,
        usedIpAdapter: !effectiveNoHuman && resolvedIpScale > 0 && Boolean(body.referenceImageUrl || effectiveRefs.length),
        facesDetected: Array.isArray(result.faces) ? result.faces.length : undefined,
        bubbles: placedBubbles?.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
      });

      return NextResponse.json({
        success: true,
        traceId,
        panelImage: result,
        placedBubbles,
        panelReview,
        directionTrace: {
          traceId,
          ledgerSource,
          resolutionMode,
          effectiveEventId,
          effectiveTimelineVersion,
          sceneCategory: shotDecision.sceneCategory,
          allowRegionalSplit: shotDecision.allowRegionalSplit,
          ipAdapterScale: resolvedIpScale,
          usedFramePlan: Boolean(framePlan),
          resolvedStateIds: Object.keys(resolvedStates),
          resolvedStates,
          referenceImageUrlsUsed: effectiveRefs,
          resolvedPromptEn: finalPrompt,
          warnings: [...continuityWarnings, ...shotDecision.warnings],
        },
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
