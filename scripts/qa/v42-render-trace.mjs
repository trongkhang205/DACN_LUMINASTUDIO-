import { createHash } from "node:crypto";

export function alignTo64(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.max(64, Math.round(num / 64) * 64);
}

export function tracePanel(request = {}, response = {}) {
  const reqW = Number(request.width) || 0;
  const reqH = Number(request.height) || 0;
  const alignedW = alignTo64(reqW);
  const alignedH = alignTo64(reqH);
  const alignedPixels = alignedW * alignedH;

  const requestedSteps =
    typeof request.steps === "number" && Number.isFinite(request.steps) ? request.steps : "unknown";
  const effectiveSteps =
    typeof response.steps === "number" && Number.isFinite(response.steps)
      ? response.steps
      : typeof response.effective_steps === "number" && Number.isFinite(response.effective_steps)
      ? response.effective_steps
      : "unknown";

  const requestedRefs = Array.isArray(request.reference_images_base64)
    ? request.reference_images_base64.filter(Boolean).length
    : request.reference_image_base64
    ? 1
    : 0;

  const effectiveIpUsed =
    typeof response.used_ip_adapter === "boolean" ? response.used_ip_adapter : "unknown";
  const effectiveRegionalMask =
    typeof response.used_regional_mask === "boolean" ? response.used_regional_mask : "unknown";

  const requestedFaceDetailer =
    typeof request.enable_face_detailer === "boolean" ? request.enable_face_detailer : true;
  const facesDetected = Array.isArray(response.faces) ? response.faces.length : "unknown";
  const facesRefined =
    typeof response.faces_refined === "number" ? response.faces_refined : "unknown";

  const warnings = [];
  if (requestedRefs > 0 && effectiveIpUsed === false) {
    warnings.push("renderer_dropped_reference_ip_adapter");
  }
  if (requestedFaceDetailer && facesRefined === 0 && typeof facesDetected === "number" && facesDetected > 0) {
    warnings.push("face_detailer_requested_but_zero_refined");
  }
  if (alignedPixels > 0 && alignedPixels < 520_000) {
    warnings.push("below_sdxl_520k_floor");
  }

  const promptHash = request.prompt
    ? createHash("sha256").update(String(request.prompt)).digest("hex").slice(0, 16)
    : "unknown";

  return {
    requested: {
      width: reqW || "unknown",
      height: reqH || "unknown",
      alignedWidth: alignedW || "unknown",
      alignedHeight: alignedH || "unknown",
      alignedPixels: alignedPixels || "unknown",
      quality: request.quality ?? "unknown",
      steps: requestedSteps,
      seed: typeof request.seed === "number" ? request.seed : "unknown",
      sceneCategory: request.scene_category ?? "unknown",
      referenceCount: requestedRefs,
      ipAdapterScale: typeof request.ip_adapter_scale === "number" ? request.ip_adapter_scale : "unknown",
      enableFaceDetailer: requestedFaceDetailer,
      promptHash,
    },
    effective: {
      model: response.model ?? "unknown",
      steps: effectiveSteps,
      cfgScale: typeof response.cfg_scale === "number" ? response.cfg_scale : "unknown",
      usedIpAdapter: effectiveIpUsed,
      usedRegionalMask: effectiveRegionalMask,
      facesDetected,
      facesRefined,
      cacheHit: typeof response.cached === "boolean" ? response.cached : "unknown",
      gpuTempC: typeof response.gpu_temp_c === "number" ? response.gpu_temp_c : "unknown",
      latencyMs: typeof response.latency_ms === "number" ? response.latency_ms : "unknown",
      error: response.error ?? null,
    },
    warnings,
  };
}
