/**
 * V43 G15 — Unified Storyboard & Frame Plan Builder (integrating G14 Character State + V42 planShot/Quality/Review)
 */
import { planShot, type ShotSceneType } from "@/lib/studio/panel-direction";
import { resolvePanelQuality, SDXL_MIN_ALIGNED_PIXELS, type V42QualityPreset } from "@/lib/studio/panel-quality";
import type { ResolvedCharacterState } from "@/lib/studio/character-state";

export interface FrameSceneInput {
  id: string;
  sourceIds: string[];
  eventId: string;
  locationId: string;
  locationEn: string;
  camera: string;
  action: string;
  sceneKind: "character" | "interaction" | "combat" | "object" | "scenery";
  visibleIds: string[];
  offscreenIds?: string[];
  dialogueIds?: string[];
  isContactInteraction?: boolean;
  aspectRatio?: "3:4" | "4:3" | "1:1" | "16:9" | "9:16";
  quality?: "draft" | "fast" | "ultra";
  revision: number;
}

export interface BuiltFramePlan {
  id: string;
  sourceIds: string[];
  visibleIds: string[];
  offscreenIds: string[];
  referenceIds: string[];
  camera: string;
  action: string;
  locationId: string;
  dialogueIds: string[];
  promptEn: string;
  estimatedClipTokens: number;
  width: number;
  height: number;
  alignedPixels: number;
  enableFaceDetailer: boolean;
  allowRegionalSplit: boolean;
  ipAdapterScale: number;
  revision: number;
}

export function estimateClipTokens(prompt: string): number {
  const cleaned = String(prompt ?? "").trim();
  if (!cleaned) return 0;
  const tokens = cleaned.split(/[\s,;:()]+/).filter(Boolean);
  return tokens.reduce((acc, tok) => acc + Math.max(1, Math.ceil(tok.length / 6)), 0);
}

export function compactPromptToTokenBudget(segments: readonly string[], maxTokens = 72): { prompt: string; tokens: number } {
  const kept: string[] = [];
  let running = 0;
  for (const raw of segments) {
    const seg = String(raw ?? "").trim().replace(/^,+|,+$/g, "");
    if (!seg) continue;
    const cost = estimateClipTokens(seg) + (kept.length > 0 ? 1 : 0);
    if (running + cost > maxTokens) continue;
    kept.push(seg);
    running += cost;
  }
  const prompt = kept.join(", ");
  return { prompt, tokens: estimateClipTokens(prompt) };
}

function stripForgePortraitTags(traits: string): string {
  return String(traits ?? "")
    .replace(/\b(?:1girl|1boy|solo|character reference portrait|character sheet|reference sheet|simple white background|white background|plain background|front view|portrait)\b,?/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/,\s*,+/g, ",")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
}

export function buildFramePlan(
  scene: FrameSceneInput,
  stateMap: Readonly<Record<string, ResolvedCharacterState>>
): BuiltFramePlan {
  const offscreenSet = new Set((scene.offscreenIds ?? []).map((id) => id.trim()).filter(Boolean));
  const visibleIds = (scene.visibleIds ?? []).filter((id) => Boolean(id) && !offscreenSet.has(id));
  const offscreenIds = [...offscreenSet];

  const isNoHumanScene = visibleIds.length === 0 || scene.sceneKind === "object" || scene.sceneKind === "scenery";
  const isEmbraceOrContact = Boolean(scene.isContactInteraction) && visibleIds.length === 2;
  const visibleStates = visibleIds.map((id) => stateMap[id]).filter(Boolean);

  const prioritizedSegments: string[] = [];
  if (isNoHumanScene) {
    prioritizedSegments.push(scene.camera, scene.action, scene.locationEn);
  } else if (visibleIds.length >= 2) {
    // [V43.1 D2 Fix] Multi-character scenes put headcount + action FIRST in CLIP chunk 1 so portraits never override 2-person framing!
    prioritizedSegments.push(`${visibleIds.length}people`, scene.action, scene.camera);
    for (const st of visibleStates) {
      prioritizedSegments.push(stripForgePortraitTags(st.fixedTraitsEn), st.outfitId.replaceAll("_", " "));
      for (const inj of st.injuries) prioritizedSegments.push(inj.replaceAll("_", " "));
      for (const prop of st.propIds) prioritizedSegments.push(`holding ${prop.replaceAll("_", " ")}`);
    }
    prioritizedSegments.push(scene.locationEn);
  } else {
    prioritizedSegments.push(scene.camera);
    for (const st of visibleStates) {
      prioritizedSegments.push(stripForgePortraitTags(st.fixedTraitsEn), st.outfitId.replaceAll("_", " "));
      for (const inj of st.injuries) prioritizedSegments.push(inj.replaceAll("_", " "));
      for (const prop of st.propIds) prioritizedSegments.push(`holding ${prop.replaceAll("_", " ")}`);
    }
    prioritizedSegments.push(scene.action, scene.locationEn);
  }

  const compacted = compactPromptToTokenBudget(prioritizedSegments, 68);

  const shotSceneType: ShotSceneType = isNoHumanScene
    ? scene.sceneKind === "scenery"
      ? "wide_scenery_vehicle"
      : "object_scenery"
    : isEmbraceOrContact
    ? "two_person_contact"
    : visibleIds.length >= 2
    ? "two_person_dialogue"
    : "character_solo";

  const shot = planShot({
    sceneType: shotSceneType,
    shotScale: /wide|establishing/i.test(scene.camera) ? "wide" : /close/i.test(scene.camera) ? "close_up" : "medium",
    visibleCharacterIds: visibleIds,
    speakerCharacterId: offscreenIds[0] ?? visibleIds[0] ?? null,
    interaction: isEmbraceOrContact ? "hug" : visibleIds.length >= 2 ? "dialogue" : "none",
    basePromptEn: compacted.prompt,
  });

  // Resolve reference image IDs strictly for shot.referenceCharacterIds (NEVER offscreen speakers!)
  const referenceIds = shot.referenceCharacterIds
    .flatMap((charId) => (stateMap[charId]?.referenceIds ?? []).slice(0, 1))
    .slice(0, 2);

  const ratio = scene.aspectRatio ?? "3:4";
  const baseDims =
    ratio === "16:9"
      ? { width: 1024, height: 576 }
      : ratio === "4:3"
      ? { width: 1024, height: 768 }
      : ratio === "1:1"
      ? { width: 896, height: 896 }
      : ratio === "9:16"
      ? { width: 640, height: 1088 }
      : { width: 768, height: 1024 };

  const preset: V42QualityPreset =
    scene.quality === "draft" ? "quick_draft" : scene.quality === "ultra" ? "high_detail" : "balanced";

  const qual = resolvePanelQuality({
    preset,
    width: baseDims.width,
    height: baseDims.height,
    sceneCategory: shot.sceneCategory,
    isHeroOrClimax: scene.sceneKind === "combat" || isEmbraceOrContact,
  });

  if (qual.alignedPixels < SDXL_MIN_ALIGNED_PIXELS) {
    throw new Error(`Aligned pixel floor violated: ${qual.alignedPixels} < ${SDXL_MIN_ALIGNED_PIXELS}`);
  }

  return {
    id: scene.id,
    sourceIds: [...scene.sourceIds],
    visibleIds,
    offscreenIds,
    referenceIds,
    camera: scene.camera,
    action: scene.action,
    locationId: scene.locationId,
    dialogueIds: [...(scene.dialogueIds ?? [])],
    promptEn: shot.directedPromptEn,
    estimatedClipTokens: estimateClipTokens(shot.directedPromptEn),
    width: qual.width,
    height: qual.height,
    alignedPixels: qual.alignedPixels,
    enableFaceDetailer: qual.enableFaceDetailer,
    allowRegionalSplit: shot.allowRegionalSplit,
    ipAdapterScale: shot.ipAdapterScale,
    revision: scene.revision,
  };
}
