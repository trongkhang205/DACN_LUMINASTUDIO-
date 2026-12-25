import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { pendingStatuses, type BasePageEntry } from "./chapter-execution";

export {
  AppendRequest,
  formatAppendProgressVi,
  MAX_APPEND_BATCH_PAGES,
  planAppendBatches,
} from "./page-plan";
export type { AppendRequest as AppendRequestType } from "./page-plan";

/**
 * Tạo khóa chính job xác định theo cặp (userId, requestId) chuẩn UUID v5-shaped.
 * Bảo đảm 2 tài khoản khác nhau không bao giờ va chạm cùng requestId,
 * đồng thời khóa chính SQL Server ngăn tuyệt đối tạo trùng job khi gửi lặp.
 */
export function appendJobId(userId: string, requestId: string): string {
  const bytes = Buffer.from(
    createHash("sha256")
      .update(`v40-append:${userId.trim()}:${requestId.trim().toLowerCase()}`)
      .digest()
      .subarray(0, 16)
  );
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([k, v]) => [k, canonicalizeJson(v)]));
  }
  return value;
}

export function appendPayloadHash(payload: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeJson(payload)))
    .digest("hex");
}

type Scope = { userId: string; projectId: string; chapterId: string };

export async function pageState(tx: Prisma.TransactionClient, where: Scope): Promise<BasePageEntry[]> {
  const pages = await tx.studioComicPage.findMany({
    where,
    orderBy: [{ pageNumber: "asc" }, { id: "asc" }],
    select: { id: true, pageNumber: true, updatedAt: true },
  });
  return pages.map((p) => ({ ...p, updatedAt: p.updatedAt.toISOString() }));
}
export type PageState = BasePageEntry[];

export function revision(chapter: { id: string; updatedAt: Date }, pages: PageState): string {
  return createHash("sha256")
    .update(JSON.stringify([chapter.id, chapter.updatedAt.toISOString(), pages]))
    .digest("hex");
}

export async function otherWriter(tx: Prisma.TransactionClient, scope: Scope, except?: string): Promise<boolean> {
  const jobs = await tx.studioRenderJob.findMany({
    where: {
      projectId: scope.projectId,
      jobType: "chapter_production",
      status: { in: pendingStatuses },
      ...(except ? { id: { not: except } } : {}),
    },
    select: { payloadJson: true },
  });
  return jobs.some((job) => {
    try {
      const id = JSON.parse(job.payloadJson).chapterId;
      return !id || id === scope.chapterId;
    } catch {
      return true;
    }
  });
}

export function sameBase(actual: PageState, base: PageState): boolean {
  return (
    actual.length >= base.length &&
    base.every(
      (p, i) =>
        p.id === actual[i]?.id &&
        p.pageNumber === actual[i]?.pageNumber &&
        p.updatedAt === actual[i]?.updatedAt
    )
  );
}
