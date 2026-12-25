export type ClientDeviceTier = "high" | "medium" | "light";

export interface ClientOffloadCapabilities {
  tier: ClientDeviceTier;
  tierLabelVi: string;
  cores: number;
  memoryGb: number | null;
  canCanvasCompose: boolean;
  canBrowserSpeech: boolean;
  hasWebGpu: boolean;
  hasIndexedDb: boolean;
}

/**
 * [V32-3] Đo nhẹ năng lực thiết bị khách ngay trên trình duyệt (0 tải model nặng, 0 làm giật điện thoại)
 * để hỗ trợ giảm tải an toàn cho máy chủ (Canvas ghép ảnh, Web Speech TTS, Cache cục bộ).
 */
export function probeClientOffloadCapabilities(): ClientOffloadCapabilities {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      tier: "medium",
      tierLabelVi: "Chuẩn",
      cores: 4,
      memoryGb: null,
      canCanvasCompose: false,
      canBrowserSpeech: false,
      hasWebGpu: false,
      hasIndexedDb: false,
    };
  }

  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: unknown };
  const cores = Math.max(1, Number(nav.hardwareConcurrency || 4));
  const memoryGb = typeof nav.deviceMemory === "number" ? nav.deviceMemory : null;
  const canCanvasCompose = typeof document !== "undefined" && typeof document.createElement === "function";
  const canBrowserSpeech = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  const hasWebGpu = Boolean(nav.gpu);
  const hasIndexedDb = "indexedDB" in window;

  let tier: ClientDeviceTier = "medium";
  if ((memoryGb !== null && memoryGb <= 3) || cores <= 2) {
    tier = "light";
  } else if (hasWebGpu || (cores >= 8 && (memoryGb === null || memoryGb >= 8))) {
    tier = "high";
  }

  const tierLabelVi =
    tier === "high"
      ? "Máy khỏe (Hỗ trợ giảm tải tối đa)"
      : tier === "medium"
      ? "Máy chuẩn (Hỗ trợ Canvas & TTS cục bộ)"
      : "Tiết kiệm RAM (Ưu tiên xử lý Server)";

  return {
    tier,
    tierLabelVi,
    cores,
    memoryGb,
    canCanvasCompose,
    canBrowserSpeech,
    hasWebGpu,
    hasIndexedDb,
  };
}
