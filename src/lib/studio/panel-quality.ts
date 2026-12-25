import type { RenderQualityMode } from "./image-gen";

export const SDXL_MIN_ALIGNED_PIXELS = 520_000;

export type V42QualityPreset = "quick_draft" | "balanced" | "high_detail";

export interface QualityInput {
  preset: V42QualityPreset;
  width: number;
  height: number;
  sceneCategory: "landscape" | "object" | "character" | "two_person";
  isHeroOrClimax?: boolean;
  authorUpgradeRequested?: boolean;
}

export interface QualityDecision {
  quality: RenderQualityMode;
  width: number;
  height: number;
  alignedPixels: number;
  enableFaceDetailer: boolean;
  reason: string;
}

export function alignDimension64(n: number): number {
  const safe = Number.isFinite(n) && n > 0 ? n : 640;
  return Math.max(512, Math.round(safe / 64) * 64);
}

export function enforceSdxlFloor(width: number, height: number): { width: number; height: number; alignedPixels: number } {
  let w = alignDimension64(width);
  let h = alignDimension64(height);
  while (w * h < SDXL_MIN_ALIGNED_PIXELS) {
    if (w <= h) w += 64;
    else h += 64;
  }
  return { width: w, height: h, alignedPixels: w * h };
}

export function resolvePanelQuality(input: QualityInput): QualityDecision {
  const isHumanScene = input.sceneCategory === "character" || input.sceneCategory === "two_person";
  const baseFloor = enforceSdxlFloor(input.width, input.height);

  if (input.preset === "quick_draft" && !input.authorUpgradeRequested) {
    return {
      quality: "draft",
      width: baseFloor.width,
      height: baseFloor.height,
      alignedPixels: baseFloor.alignedPixels,
      enableFaceDetailer: false,
      reason: "quick_draft_fast_iteration",
    };
  }

  if (input.preset === "high_detail" || input.authorUpgradeRequested) {
    const target = enforceSdxlFloor(Math.max(baseFloor.width, 832), Math.max(baseFloor.height, 1024));
    return {
      quality: "ultra",
      width: target.width,
      height: target.height,
      alignedPixels: target.alignedPixels,
      enableFaceDetailer: isHumanScene,
      reason: input.authorUpgradeRequested ? "author_requested_upgrade" : "high_detail_preset",
    };
  }

  // Balanced preset: Fast + Face Detailer on character/two-person/climax frames; Fast without Face Detailer on pure scenery
  const target =
    input.isHeroOrClimax || input.sceneCategory === "two_person"
      ? enforceSdxlFloor(Math.max(baseFloor.width, 768), Math.max(baseFloor.height, 1024))
      : enforceSdxlFloor(Math.max(baseFloor.width, 640), Math.max(baseFloor.height, 896));

  return {
    quality: "fast",
    width: target.width,
    height: target.height,
    alignedPixels: target.alignedPixels,
    enableFaceDetailer: isHumanScene,
    reason: isHumanScene ? "balanced_fast_with_face_detailer" : "balanced_fast_scenery",
  };
}
