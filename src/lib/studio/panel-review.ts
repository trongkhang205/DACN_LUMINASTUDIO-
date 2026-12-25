import { SDXL_MIN_ALIGNED_PIXELS } from "./panel-quality";

export interface ReviewInput {
  panelIndex: number;
  imageUrl?: string | null;
  width?: number;
  height?: number;
  byteHash?: string | null;
  previousPanelHash?: string | null;
  sceneCategory?: "landscape" | "object" | "character" | "two_person";
  usedIpAdapter?: boolean;
  facesDetected?: number;
  bubbles?: Array<{ x: number; y: number; width: number; height: number }>;
}

export interface ReviewFinding {
  code: string;
  severity: "error" | "warning";
  panelIndex: number;
  evidence: string;
}

export function inspectPanel(input: ReviewInput): ReviewFinding[] {
  const findings: ReviewFinding[] = [];
  const idx = input.panelIndex;

  if (!input.imageUrl || !String(input.imageUrl).trim()) {
    findings.push({
      code: "MISSING_IMAGE_URL",
      severity: "error",
      panelIndex: idx,
      evidence: "Khung thiếu đường dẫn ảnh đầu ra.",
    });
    return findings;
  }

  const w = Number(input.width || 0);
  const h = Number(input.height || 0);
  if (w > 0 && h > 0 && w * h < SDXL_MIN_ALIGNED_PIXELS) {
    findings.push({
      code: "BELOW_SDXL_FLOOR",
      severity: "error",
      panelIndex: idx,
      evidence: `Độ phân giải ${w}x${h} (${w * h} px) thấp hơn sàn ${SDXL_MIN_ALIGNED_PIXELS} px.`,
    });
  }

  if (input.byteHash && input.previousPanelHash && input.byteHash === input.previousPanelHash) {
    findings.push({
      code: "DUPLICATE_ADJACENT_BYTES",
      severity: "warning",
      panelIndex: idx,
      evidence: "Ảnh trùng byte với khung liền trước; cần tác giả duyệt xem có bị lặp cảnh.",
    });
  }

  if ((input.sceneCategory === "object" || input.sceneCategory === "landscape") && input.usedIpAdapter) {
    findings.push({
      code: "UNEXPECTED_HUMAN_REF_ON_SCENERY",
      severity: "warning",
      panelIndex: idx,
      evidence: "Khung cảnh/đồ vật nhưng có bật IP-Adapter nhân vật.",
    });
  }

  if (input.sceneCategory === "two_person" && typeof input.facesDetected === "number" && input.facesDetected < 2) {
    findings.push({
      code: "TWO_PERSON_FACE_REVIEW",
      severity: "warning",
      panelIndex: idx,
      evidence: `Cảnh 2 người nhưng chỉ phát hiện ${input.facesDetected} khuôn mặt; chuyển tác giả duyệt.`,
    });
  }

  for (const b of input.bubbles || []) {
    if (b.x < 0 || b.y < 0 || b.x + b.width > 100.5 || b.y + b.height > 100.5) {
      findings.push({
        code: "BUBBLE_OUT_OF_BOUNDS",
        severity: "error",
        panelIndex: idx,
        evidence: `Bóng thoại vượt ranh giới khung (${b.x}, ${b.y}, ${b.width}, ${b.height}).`,
      });
    }
  }

  return findings;
}

export interface RevisionRecord {
  projectId: string;
  ownerUserId: string;
  pageId: string;
  currentRevision: number;
  panels: Array<{ panelIndex: number; imageUrl: string; previousImageUrl?: string | null }>;
  appliedRequestIds: string[];
}

export interface RevisionInput {
  sessionUserId: string;
  projectId: string;
  pageId: string;
  panelIndex: number;
  expectedRevision: number;
  requestId: string;
  candidateImageUrl: string;
  approved: boolean;
}

export interface RevisionResult {
  ok: boolean;
  status: 200 | 400 | 403 | 409;
  reason?: string;
  newRevision?: number;
  idempotentReplay?: boolean;
  previousImageUrl?: string | null;
}

export function applyPanelRevision(record: RevisionRecord, input: RevisionInput): RevisionResult {
  if (record.ownerUserId !== input.sessionUserId) {
    return { ok: false, status: 403, reason: "Không có quyền sửa trang của dự án này." };
  }
  if (record.projectId !== input.projectId || record.pageId !== input.pageId) {
    return { ok: false, status: 403, reason: "Trang không thuộc đúng dự án." };
  }
  if (record.appliedRequestIds.includes(input.requestId)) {
    return { ok: true, status: 200, newRevision: record.currentRevision, idempotentReplay: true };
  }
  if (!input.approved) {
    return { ok: false, status: 400, reason: "Ảnh ứng viên chưa được duyệt nên giữ nguyên bản cũ." };
  }
  if (record.currentRevision !== input.expectedRevision) {
    return { ok: false, status: 409, reason: "Trang đã thay đổi ở phiên khác; từ chối ghi đè muộn." };
  }
  const slot = record.panels.find((p) => p.panelIndex === input.panelIndex);
  if (!slot) {
    return { ok: false, status: 400, reason: "Không tìm thấy khung cần sửa." };
  }

  const previousImageUrl = slot.imageUrl;
  slot.previousImageUrl = previousImageUrl;
  slot.imageUrl = input.candidateImageUrl;
  record.currentRevision += 1;
  record.appliedRequestIds.push(input.requestId);

  return {
    ok: true,
    status: 200,
    newRevision: record.currentRevision,
    previousImageUrl,
  };
}
