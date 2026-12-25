export const V42_PROTECTED_DEMO_IDS = new Set([
  "348ce9d3-e705-4555-ae68-16de7b09b625", // Phá Vây Hủy Diệt
  "77913623-5454-4f11-a7e6-a581d3ba68a6", // Thanh Vân Tử Lôi Kiếm
  "817374c0-1f13-4e81-a0aa-8a0b5030c7c0", // Chuyến tàu lúc 0 giờ 17
]);

export interface V42Flags {
  direction: boolean;
  layout: boolean;
  quality: boolean;
  review: boolean;
}

export function isV42ProtectedDemo(projectId: string | null | undefined): boolean {
  if (!projectId) return false;
  return V42_PROTECTED_DEMO_IDS.has(projectId.trim());
}

export function getV42FlagsForProject(projectId: string | null | undefined): V42Flags {
  const off: V42Flags = { direction: false, layout: false, quality: false, review: false };
  if (!projectId || isV42ProtectedDemo(projectId)) return off;

  const allowRaw = (process.env.V42_QA_PROJECT_IDS || "").trim();
  if (allowRaw) {
    const allowed = new Set(allowRaw.split(",").map((s) => s.trim()).filter(Boolean));
    if (!allowed.has(projectId.trim())) return off;
  }

  return {
    direction: process.env.V42_DIRECTION === "1",
    layout: process.env.V42_LAYOUT === "1",
    quality: process.env.V42_QUALITY === "1",
    review: process.env.V42_REVIEW === "1",
  };
}
