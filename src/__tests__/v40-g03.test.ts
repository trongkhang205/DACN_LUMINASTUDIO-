import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { assembleBeatSheet } from "@/lib/studio/chapter-beat-planner";
import { buildPlan } from "@/lib/studio/page-plan";
import { Production } from "@/lib/studio/chapter-production";
import {
  AppendRequest,
  MAX_APPEND_BATCH_PAGES,
  appendJobId,
  appendPayloadHash,
  formatAppendProgressVi,
  planAppendBatches,
  revision,
  sameBase,
} from "@/lib/studio/chapter-append";
import {
  cancelChapter,
  emptyCheckpoint,
  operationFor,
  runChapterPhases,
} from "@/lib/studio/chapter-execution";
import { composeComicPageImage } from "@/lib/studio/page-composer";

function makeBasePages(count: number, startNum = 1) {
  return Array.from({ length: count }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(startNum + i).padStart(12, "0")}`,
    pageNumber: startNum + i,
    updatedAt: new Date(Date.UTC(2026, 11, 24, 1, 0, i)).toISOString(),
  }));
}

describe("V40 G03 — Chapter batch append, checkpoint v2, and fault recovery", () => {
  it("validates AppendRequest without 15-page minimum and enforces batch split confirmation above MAX_APPEND_BATCH_PAGES", () => {
    expect(MAX_APPEND_BATCH_PAGES).toBe(10);
    expect(() => planAppendBatches(0)).toThrow();
    expect(() => planAppendBatches(-3)).toThrow();
    expect(() => planAppendBatches(2.5)).toThrow();

    expect(planAppendBatches(1)).toEqual({
      requiresSplitConfirmation: false,
      maxPerBatch: 10,
      batches: [1],
    });
    expect(planAppendBatches(5)).toEqual({
      requiresSplitConfirmation: false,
      maxPerBatch: 10,
      batches: [5],
    });
    expect(planAppendBatches(10)).toEqual({
      requiresSplitConfirmation: false,
      maxPerBatch: 10,
      batches: [10],
    });
    expect(planAppendBatches(13)).toEqual({
      requiresSplitConfirmation: true,
      maxPerBatch: 10,
      batches: [10, 3],
    });

    for (const format of ["cinematic", "manga_weekly", "webtoon_standard"] as const) {
      for (const addCount of [1, 3, 5, 10]) {
        const sheet = assembleBeatSheet(format, addCount, "Nối tiếp hành trình qua cầu gãy", [], {}, true);
        const plan = sheet.pagePlan ?? buildPlan(format, sheet);
        const base = makeBasePages(15);
        const baseRev = revision({ id: "chap-1", updatedAt: new Date("2026-12-24T01:00:00.000Z") }, base);
        const reqId = randomUUID();
        const projectId = randomUUID();
        const chapterId = randomUUID();

        const reqParsed = AppendRequest.safeParse({
          projectId,
          chapterId,
          requestId: reqId,
          baseRevision: baseRev,
          pages: plan.pages,
          instruction: "Nối tiếp hành trình qua cầu gãy",
        });
        expect(reqParsed.success).toBe(true);

        const prod = Production.safeParse({
          projectId,
          chapterId,
          approved: true,
          intent: "append",
          append: {
            requestId: reqId,
            baseRevision: baseRev,
            baseCount: 15,
            pages: plan.pages,
            instruction: "Nối tiếp hành trình qua cầu gãy",
          },
          formatPreset: format,
          beatSheet: { ...sheet, pagePlan: plan },
          renderMode: "draft_all",
          adaptiveResolution: true,
          artStyle: "manhwa_color",
          lockedCharacterIds: [],
          localOnly: true,
        });
        expect(prod.success).toBe(true);
      }

      // Reject > MAX_APPEND_BATCH_PAGES in a single unsplit append payload
      const overSheet = assembleBeatSheet(format, 15, "Đợt vượt ngưỡng tài nguyên 16GB RAM", [], {}, true);
      const overPlan = overSheet.pagePlan ?? buildPlan(format, overSheet);
      const overProd = Production.safeParse({
        projectId: randomUUID(),
        chapterId: randomUUID(),
        approved: true,
        intent: "append",
        append: {
          requestId: randomUUID(),
          baseRevision: "a".repeat(64),
          baseCount: 15,
          pages: overPlan.pages,
          instruction: "Đợt vượt ngưỡng tài nguyên 16GB RAM",
        },
        formatPreset: format,
        beatSheet: { ...overSheet, pagePlan: overPlan },
        renderMode: "draft_all",
        adaptiveResolution: true,
        artStyle: "manhwa_color",
        lockedCharacterIds: [],
        localOnly: true,
      });
      expect(overProd.success).toBe(false);
    }
  });

  it("scopes idempotency keys by (userId, requestId) and detects payload hash conflicts", () => {
    const reqId = randomUUID();
    const idUserA1 = appendJobId("user-a", reqId);
    const idUserA2 = appendJobId("user-a", reqId);
    const idUserB = appendJobId("user-b", reqId);

    expect(idUserA1).toBe(idUserA2);
    expect(idUserA1).not.toBe(idUserB);
    expect(idUserA1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const sheet = assembleBeatSheet("webtoon_standard", 5, "Đoạn nối ga đêm", [], {}, true);
    const projectId = randomUUID();
    const chapterId = randomUUID();
    const basePayload = Production.parse({
      projectId,
      chapterId,
      approved: true,
      intent: "append",
      append: {
        requestId: reqId,
        baseRevision: "b".repeat(64),
        baseCount: 15,
        pages: sheet.pagePlan!.pages,
        instruction: "Đoạn nối ga đêm",
      },
      formatPreset: "webtoon_standard",
      beatSheet: sheet,
      renderMode: "draft_all",
      adaptiveResolution: true,
      artStyle: "manhwa_color",
      lockedCharacterIds: [],
      localOnly: true,
    });

    const tampered = Production.parse({
      ...basePayload,
      append: {
        ...basePayload.append!,
        instruction: "Đoạn nối KHÁC nội dung trên cùng requestId",
      },
    });

    expect(appendPayloadHash(basePayload)).toBe(appendPayloadHash(structuredClone(basePayload)));
    expect(appendPayloadHash(basePayload)).not.toBe(appendPayloadHash(tampered));
  });

  it("fences checkpoint v2 with operation='append', formats live status, and surfaces unfinished remainder on cancel", () => {
    expect(formatAppendProgressVi(15, 2, 5)).toBe("Đã lưu 17 trang · đang thêm 2/5");

    const base = makeBasePages(15);
    const cp = emptyCheckpoint();
    cp.operation = "append";
    cp.batch = {
      version: 2,
      requestId: randomUUID(),
      requestHash: "c".repeat(64),
      previousChapterStatus: "COMPLETED",
      baseRevision: "d".repeat(64),
      base,
      ids: Array.from({ length: 5 }, () => randomUUID()),
      slots: {
        1: { batchIndex: 1, chapterPageNumber: 16, projectPageNumber: 18 },
        2: { batchIndex: 2, chapterPageNumber: 17, projectPageNumber: 20 },
      },
      sourceOffset: 2,
      instructionLength: 120,
      lastContext: {
        lastPageSummaryVi: "An giữ chặt vé đồng ở trang 17",
        rollingSummaries: ["Trang 16", "Trang 17"],
        totalChapterPages: 17,
      },
    };
    cp.completedPageNumbers = [1, 2];
    cp.pageIds = [cp.batch.ids[0], cp.batch.ids[1]];
    cp.scriptsByPage = {
      1: { summary: "Trang 16", panels: [] },
      2: { summary: "Trang 17", panels: [] },
      3: { summary: "Trang 18 chưa vẽ", panels: [] },
      4: { summary: "Trang 19 chưa vẽ", panels: [] },
      5: { summary: "Trang 20 chưa vẽ", panels: [] },
    };

    // Valid v2 checkpoint returns 'append' on V40 worker
    expect(operationFor(cp as unknown as Record<string, unknown>, 5)).toBe("append");
    // Missing batch v2 metadata when operation='append' is rejected (null -> auto-paused)
    expect(operationFor({ ...cp, batch: undefined } as unknown as Record<string, unknown>, 5)).toBeNull();

    // Legacy V39 worker check: only knew 'produce' | 'upgrade', so 'append' would be paused safely
    const cancelled = cancelChapter(cp, 5);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.chapterStatus).toBe("DRAFT");
    expect(cancelled.checkpoint.cancelledRemainder).toEqual({
      savedPagesTotal: 17,
      completedInBatch: 2,
      remainingInBatch: 3,
      unfinishedBatchPages: [3, 4, 5],
      unfinishedSummaries: ["Trang 18 chưa vẽ", "Trang 19 chưa vẽ", "Trang 20 chưa vẽ"],
    });
  });

  it("executes 15 -> 20 -> 30 -> 33 across all 3 styles with interruptions, staged deduplication, and atomic concurrent chapter pageNumbers", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "lumina-v40-g03-"));
    const uploads = path.join(cwd, "public", "uploads");
    fs.mkdirSync(uploads, { recursive: true });
    const panelSrc = path.join(uploads, "panel-seed.png");
    await sharp({
      create: { width: 640, height: 832, channels: 3, background: { r: 45, g: 90, b: 160 } },
    })
      .png()
      .toFile(panelSrc);
    const spy = vi.spyOn(process, "cwd").mockReturnValue(cwd);

    try {
      for (const style of ["cinematic", "manga_weekly", "webtoon_standard"] as const) {
        let projectMaxPageNumber = 15;
        const chapterPages = makeBasePages(15).map((p) => ({
          ...p,
          title: `Base ${style} #${p.pageNumber}`,
          composedImageUrl: `/api/uploads/base-${style}-${p.pageNumber}.jpg`,
        }));
        const originalBaseSnapshot = structuredClone(chapterPages);
        let chapterUpdatedAt = new Date("2026-12-24T02:00:00.000Z");

        for (const [stepIdx, batchLen] of [5, 10, 3].entries()) {
          const sheet = assembleBeatSheet(style, batchLen, `Đợt nối ${stepIdx + 1} kiểu ${style}`, [], {}, true);
          const plan = sheet.pagePlan!;
          const baseState = chapterPages.map(({ id, pageNumber, updatedAt }) => ({ id, pageNumber, updatedAt }));
          const baseRev = revision({ id: `ch-${style}`, updatedAt: chapterUpdatedAt }, baseState);

          const cp = emptyCheckpoint();
          cp.operation = "append";
          cp.heroPageNumbers = plan.pages.filter((p) => p.hero).map((p) => p.index);
          cp.batch = {
            version: 2,
            requestId: randomUUID(),
            requestHash: "e".repeat(64),
            previousChapterStatus: "COMPLETED",
            baseRevision: baseRev,
            base: structuredClone(baseState),
            ids: Array.from({ length: batchLen }, () => randomUUID()),
            slots: {},
            sourceOffset: 0,
            instructionLength: 42,
            lastContext: null,
          };

          const composeForSlot = async (n: number, upgrade: boolean) => {
            const spec = plan.pages[n - 1];
            const stableKey = upgrade
              ? `${cp.batch!.ids[n - 1].replace(/-/g, "")}_ultra`
              : cp.batch!.ids[n - 1].replace(/-/g, "");
            const composed = await composeComicPageImage({
              userId: "qa_g03",
              layout: spec.layout,
              direction: plan.direction,
              panelImageUrls: Array.from({ length: spec.panelCount }, () => "/api/uploads/panel-seed.png"),
              stableKey,
            });
            return {
              title: `${style} batch ${stepIdx + 1} page ${n}`,
              layoutTemplate: spec.layout,
              composedImageUrl: composed.imageUrl,
              panelsJson: "{}",
            };
          };

          let crashedAt17 = stepIdx === 0;
          let crashedBeforeCommit = stepIdx === 1;

          const runAttempt = () =>
            runChapterPhases(cp, batchLen, {
              script: async (n) => ({
                summary: `${style} p${chapterPages.length + n}`,
                layout: plan.pages[n - 1].layout,
                panels: Array.from({ length: plan.pages[n - 1].panelCount }, (_, k) => ({
                  prompt: "harbor lantern in rain",
                  dialogue: "",
                  shot: "wide shot",
                  cast: [],
                  seed: 100 + k,
                  scene: 1,
                })),
              }),
              saveScript: async () => {},
              release: async () => {},
              render: async (n, upgrade) => {
                if (!cp.staged || cp.staged.index !== n || cp.staged.upgrade !== upgrade) {
                  const page = await composeForSlot(n, upgrade);
                  cp.staged = { index: n, upgrade, page };
                }
                if (crashedBeforeCommit && n === 4) {
                  crashedBeforeCommit = false;
                  throw new Error("Simulated crash after file verified before SQL commit");
                }
                return cp.batch!.ids[n - 1];
              },
              commit: async (n, upgrade) => {
                expect(sameBase(chapterPages, cp.batch!.base)).toBe(true);
                const page = cp.staged!.page;
                cp.staged = undefined;
                if (!upgrade) {
                  // Simulate another Chapter in the same project atomically claiming a pageNumber concurrently
                  projectMaxPageNumber += 1; // Other chapter took one slot
                  const assignedProjectPageNum = ++projectMaxPageNumber;
                  const id = cp.batch!.ids[n - 1];
                  const nowIso = new Date(Date.UTC(2026, 11, 24, 3, stepIdx, n)).toISOString();
                  chapterPages.push({
                    id,
                    pageNumber: assignedProjectPageNum,
                    updatedAt: nowIso,
                    title: page.title,
                    composedImageUrl: page.composedImageUrl,
                  });
                  cp.pageVersions[n] = nowIso;
                  cp.batch!.sourceOffset = n;
                  cp.batch!.slots[n] = {
                    batchIndex: n,
                    chapterPageNumber: cp.batch!.base.length + n,
                    projectPageNumber: assignedProjectPageNum,
                  };
                  cp.batch!.lastContext = {
                    lastPageSummaryVi: cp.scriptsByPage[n].summary,
                    rollingSummaries: cp.rollingLedger.slice(-5),
                    totalChapterPages: chapterPages.length,
                  };
                }
                if (crashedAt17 && chapterPages.length === 17) {
                  crashedAt17 = false;
                  throw new Error("Simulated disconnect right after page 17 commit");
                }
              },
            });

          if (stepIdx === 0) {
            await expect(runAttempt()).rejects.toThrow("page 17");
            expect(chapterPages).toHaveLength(17);
            expect(formatAppendProgressVi(cp.batch.base.length, cp.pageIds.length, batchLen)).toBe(
              "Đã lưu 17 trang · đang thêm 2/5"
            );
          } else if (stepIdx === 1) {
            await expect(runAttempt()).rejects.toThrow("before SQL commit");
            // Staged file exists, page 4 was NOT committed yet
            expect(cp.staged?.index).toBe(4);
            expect(cp.completedPageNumbers).toEqual([1, 2, 3]);
          }

          // Resume to completion without duplicating pages or files
          await runAttempt();
          chapterUpdatedAt = new Date(Date.UTC(2026, 11, 24, 4, stepIdx, 0));
        }

        // Verify 33 pages in exact chapter order, 0 duplicates, and all 15 base pages untouched
        expect(chapterPages).toHaveLength(33);
        expect(new Set(chapterPages.map((p) => p.id)).size).toBe(33);
        expect(new Set(chapterPages.map((p) => p.pageNumber)).size).toBe(33);
        expect(chapterPages.slice(0, 15)).toEqual(originalBaseSnapshot);
        for (let i = 1; i < chapterPages.length; i++) {
          expect(chapterPages[i].pageNumber).toBeGreaterThan(chapterPages[i - 1].pageNumber);
        }
      }

      // Verify deterministic stableKey produced exactly 33 - 15 = 18 * 3 = 54 raw composed files (0 duplicates from pre-commit crash!)
      const outDir = path.join(uploads, "studio", "qa_g03");
      const files = fs.readdirSync(outDir);
      expect(files.filter((f) => f.endsWith(".tmp.jpg"))).toHaveLength(0);
      expect(files).toHaveLength(18 * 3);

      // Reordering base pages invalidates sameBase immediately (never silently merges stale order)
      const base15 = makeBasePages(15);
      const reordered = [...base15];
      [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
      expect(sameBase(reordered, base15)).toBe(false);
    } finally {
      spy.mockRestore();
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 45_000);
});
