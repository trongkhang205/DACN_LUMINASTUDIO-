import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Prisma, type StudioRenderJob } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  operationFor,
  ownedLease,
  currentLease,
  expiredLease,
  assertPageMembership,
  assertUpgradeVersion,
  chapterSingleFlight,
  emptyCheckpoint,
  LEASE_MS,
  runChapterPhases,
  type Checkpoint,
} from "./chapter-execution";
import { castVersion, reviewLedger } from "./story-review";
import { Production, drawPage, scriptPage } from "./chapter-production";
import { buildServerProjectLedger, mergeChapterContinuityLedgerJson } from "./scene-continuity";
import { releaseChapterModel } from "./chapter-ai";
import { CHAPTER_FORMAT_PRESETS } from "./chapter-rules";
import { unloadLocalComicRenderer } from "./image-gen";
import { invalidCast } from "./panel-cast";
import { lockProject } from "./catalog-sync";
import {
  appendJobId,
  appendPayloadHash,
  formatAppendProgressVi,
  otherWriter,
  pageState,
  revision,
  sameBase,
} from "./chapter-append";
import { validateStudioImage } from "./page-composer";

export const chapterType = "chapter_production";
const active = ["SCRIPTING", "RENDERING"];
export const verifyMessage = "Thiếu dữ liệu xác định tác vụ. Hãy kiểm tra Chap và các trang đã lưu.";

export function readProduction(job: Pick<StudioRenderJob, "payloadJson" | "projectId">) {
  try {
    const parsed = Production.safeParse(JSON.parse(job.payloadJson));
    return parsed.success && parsed.data.projectId === job.projectId ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readOperation(job: StudioRenderJob) {
  try {
    return operationFor(
      JSON.parse(job.resultJson || "{}"),
      JSON.parse(job.payloadJson).beatSheet.totalPlannedPages
    );
  } catch {
    return null;
  }
}

export function checkpoint(job: StudioRenderJob): Checkpoint {
  const cp = emptyCheckpoint();
  const operation = readOperation(job);
  try {
    Object.assign(cp, JSON.parse(job.resultJson || "{}"));
  } catch {
    return cp;
  }
  // Keep queue summaries safe to display. Authorization still checks the raw stored result.
  if (!Array.isArray(cp.pageIds) || cp.pageIds.some((id) => typeof id !== "string")) cp.pageIds = [];
  if (!Array.isArray(cp.upgradedHeroPages)) cp.upgradedHeroPages = [];
  if (operation === "upgrade") {
    cp.operation = operation;
    cp.previousChapterStatus = "COMPLETED";
  } else if (operation === "append") {
    cp.operation = "append";
  }
  return cp;
}

const TX_OPTS = { maxWait: 15_000, timeout: 30_000 } as const;

export async function enqueueChapter(userId: string, d: Production): Promise<StudioRenderJob | null> {
  const where = { userId, projectId: d.projectId };
  const targetJobId = d.append ? appendJobId(userId, d.append.requestId) : undefined;
  const reqHash = d.append ? appendPayloadHash(d) : "";

  try {
    return await prisma.$transaction(async (tx) => {
      await lockProject(tx, d.projectId);
      const scope = { ...where, chapterId: d.chapterId };

      if (d.append && targetJobId) {
        const old = await tx.studioRenderJob.findUnique({ where: { id: targetJobId } });
        if (old) {
          if (old.userId !== userId || old.projectId !== d.projectId || old.jobType !== chapterType) {
            return null;
          }
          let oldHash = "";
          try {
            oldHash =
              JSON.parse(old.resultJson || "{}")?.batch?.requestHash ||
              appendPayloadHash(JSON.parse(old.payloadJson));
          } catch {
            return null;
          }
          return oldHash === reqHash ? old : null;
        }
      }

      if (await otherWriter(tx, scope)) return null;

      const chapter = await tx.studioComicChapter.findFirst({
        where: {
          ...where,
          id: d.chapterId,
          project: { userId, workType: { in: ["COMIC_ORIGINAL", "COMIC_ADAPTATION"] } },
        },
      });
      if (
        !chapter ||
        chapter.publishedChapterId ||
        !(d.append ? ["DRAFT", "COMPLETED"] : ["DRAFT"]).includes(chapter.status)
      ) {
        return null;
      }

      const base = await pageState(tx, scope);
      if (
        d.append
          ? base.length !== d.append.baseCount ||
            revision(chapter, base) !== d.append.baseRevision ||
            chapter.readingMode !== CHAPTER_FORMAT_PRESETS[d.formatPreset].mode
          : base.length > 0
      ) {
        return null;
      }

      const locked = await tx.studioCharacter.findMany({
        where: { ...where, id: { in: d.lockedCharacterIds } },
        select: { id: true, name: true, alias: true, updatedAt:true },
      });
      if (
        locked.length !== d.lockedCharacterIds.length ||
        d.beatSheet.scenes.some((s) => invalidCast(s.castNames, locked))
      ) {
        return null;
      }

      const review = d.beatSheet.review;
      if (review && (review.revision !== revision(chapter,base) || review.castVersion !== castVersion(locked))) return null;
      const reserved = await tx.studioComicChapter.updateMany({
        where: {
          ...where,
          id: d.chapterId,
          status: chapter.status,
          updatedAt: chapter.updatedAt,
          publishedChapterId: null,
          ...(!d.append ? { pages: { none: {} } } : {}),
        },
        data: d.append
          ? {
              status: "STORYBOARDED",
              plannedPages: base.length + d.beatSheet.totalPlannedPages,
            }
          : {
              status: "STORYBOARDED",
              readingMode: CHAPTER_FORMAT_PRESETS[d.formatPreset].mode,
              plannedPages: d.beatSheet.totalPlannedPages,
              arcTitle: d.beatSheet.arcTitle,
              colorMood: d.beatSheet.colorMood,
              title: d.beatSheet.chapterTitleVi,
            },
      });
      if (!reserved.count) return null;

      const prev = d.append
        ? chapter
        : await tx.studioComicChapter.findFirst({
            where: { ...where, chapterNumber: { lt: chapter.chapterNumber } },
            orderBy: { chapterNumber: "desc" },
            select: { continuityLedgerJson: true },
          });

      const cp = emptyCheckpoint();
      const allocatedIds = Array.from({ length: d.beatSheet.totalPlannedPages }, () => randomUUID());
      if (d.append) {
        cp.operation = "append";
        cp.batch = {
          version: 2,
          requestId: d.append.requestId,
          requestHash: reqHash,
          previousChapterStatus: chapter.status === "COMPLETED" ? "COMPLETED" : "DRAFT",
          baseRevision: d.append.baseRevision,
          base,
          ids: allocatedIds,
          slots: {},
          sourceOffset: 0,
          instructionLength: d.append.instruction.length,
          lastContext: prev?.continuityLedgerJson
            ? {
                lastPageSummaryVi: prev.continuityLedgerJson.slice(-300),
                rollingSummaries: [],
                totalChapterPages: base.length,
              }
            : null,
        };
      } else {
        cp.operation = "produce";
        cp.slotIds = allocatedIds;
      }

      if (prev?.continuityLedgerJson) {
        cp.rollingLedger.push(prev.continuityLedgerJson.slice(-1000));
      }
      cp.heroPageNumbers = Array.from(
        new Set(d.beatSheet.scenes.flatMap((s) => (s.heroSplashPage ? [s.heroSplashPage] : [])))
      );

      return tx.studioRenderJob.create({
        data: {
          ...where,
          ...(targetJobId ? { id: targetJobId } : {}),
          jobType: chapterType,
          payloadJson: JSON.stringify(d),
          resultJson: JSON.stringify(cp),
          stageMessage: d.append
            ? formatAppendProgressVi(base.length, 0, d.beatSheet.totalPlannedPages)
            : "Đã duyệt · chờ GPU",
        },
      });
    }, TX_OPTS);
  } catch (err) {
    // Handle concurrent primary-key collision on (userId, requestId) across distinct projects
    if (d.append && targetJobId && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.studioRenderJob.findUnique({ where: { id: targetJobId } });
      if (existing && existing.userId === userId && existing.projectId === d.projectId && existing.jobType === chapterType) {
        try {
          const oldHash =
            JSON.parse(existing.resultJson || "{}")?.batch?.requestHash ||
            appendPayloadHash(JSON.parse(existing.payloadJson));
          return oldHash === reqHash ? existing : null;
        } catch {
          return null;
        }
      }
      return null;
    }
    throw err;
  }
}

export async function recoverChapters() {
  return prisma.studioRenderJob.updateMany({
    where: { jobType: chapterType, status: { in: active }, updatedAt: { lt: new Date(Date.now() - LEASE_MS) } },
    data: { status: "PAUSED", stageMessage: "Mất kết nối quá 90 giây. Chạy tiếp từ trang chưa lưu." },
  });
}

async function claim() {
  return prisma.$transaction(async (tx) => {
    // SQL Server serializes the choice of queue head, even with several Next workers.
    const [head] = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT TOP (1) id, status FROM StudioRenderJob WITH (UPDLOCK,HOLDLOCK)
      WHERE jobType = 'chapter_production' AND status IN ('QUEUED','SCRIPTING','RENDERING')
      ORDER BY CASE WHEN status='QUEUED' THEN 1 ELSE 0 END, createdAt, id`;
    if (!head || head.status !== "QUEUED") return null;
    const row = await tx.studioRenderJob.findUniqueOrThrow({ where: { id: head.id } });
    if (!readProduction(row) || !readOperation(row)) {
      await tx.studioRenderJob.update({
        where: { id: row.id },
        data: { status: "PAUSED", stageMessage: verifyMessage },
      });
      return "skipped" as const;
    }
    const cp = checkpoint(row);
    // Prefix the JSON with the lease so a suspended process can never write a newer run.
    return tx.studioRenderJob.update({
      where: { id: row.id, status: "QUEUED" },
      data: {
        status: "SCRIPTING",
        stageMessage: "Đang chuẩn bị kịch bản",
        errorMessage: null,
        resultJson: JSON.stringify({ ...cp, lease: randomUUID(), lastHeartbeatAt: new Date().toISOString() }),
      },
    });
  }, TX_OPTS);
}

async function execute(job: StudioRenderJob) {
  const cp = checkpoint(job);
  const { id, userId } = job;
  const owned = ownedLease(id, cp.lease);
  const save = async (
    data: Prisma.StudioRenderJobUpdateManyMutationInput,
    tx: Prisma.TransactionClient = prisma
  ) => {
    const change = await tx.studioRenderJob.updateMany({ where: currentLease(id, cp.lease), data });
    if (!change.count) throw new Error("Lease expired");
  };
  const checkShutdown = () => {
    if (process.env.LUMINA_STOP_FILE && existsSync(process.env.LUMINA_STOP_FILE)) {
      throw new Error("Hệ thống đang dừng. Chạy tiếp từ mốc đã lưu.");
    }
  };
  let committing = false;
  // Touch the persisted checkpoint only. Skip while commit holds the SQL transaction to avoid row-lock contention.
  const heartbeat = setInterval(async () => {
    if (committing) return;
    try {
      const row = await prisma.studioRenderJob.findFirst({
        where: owned,
        select: { updatedAt: true, resultJson: true },
      });
      if (!row?.resultJson || committing) return;
      if (expiredLease(row.updatedAt)) {
        await recoverChapters();
        return;
      }
      const stored = JSON.parse(row.resultJson);
      stored.lastHeartbeatAt = new Date().toISOString();
      await prisma.studioRenderJob.updateMany({
        where: { ...currentLease(id, cp.lease), AND: { updatedAt: row.updatedAt } },
        data: { resultJson: JSON.stringify(stored) },
      });
    } catch {
      /* a lost lease fences subsequent writes */
    }
  }, 15000);
  let local = false;
  try {
    const d = Production.parse(JSON.parse(job.payloadJson));
    const { projectId, chapterId, beatSheet: b } = d;
    const snapshot = () => {
      cp.lastHeartbeatAt = new Date().toISOString();
      return JSON.stringify(b.review?.hasSource
        ? {...cp,coverage:reviewLedger(b.review,b.totalPlannedPages,cp.pageIds)} : cp);
    };
    const where = { projectId, userId };
    const chapter = await prisma.studioComicChapter.findFirstOrThrow({
      where: { ...where, id: chapterId, project: { userId } },
    });
    const cast = await prisma.studioCharacter.findMany({
      where: { ...where, id: { in: d.lockedCharacterIds } },
    });
    const allProjectCharacters = await prisma.studioCharacter.findMany({
      where,
      orderBy: { createdAt: "asc" },
    });
    const allProjectChapters = await prisma.studioComicChapter.findMany({
      where,
      orderBy: { chapterNumber: "asc" },
    });
    const projectLedger = buildServerProjectLedger({
      characters: allProjectCharacters,
      comicChapters: allProjectChapters,
    });
    if (cast.length !== d.lockedCharacterIds.length || chapter.publishedChapterId || (b.review && b.review.castVersion!==castVersion(cast))) {
      throw new Error("Chap hoặc nhân vật đã thay đổi.");
    }
    const total = b.totalPlannedPages;
    const base = cp.batch?.base ?? [];
    if (
      Boolean(cp.batch) !== Boolean(d.append) ||
      (d.append &&
        (cp.batch?.version !== 2 ||
          base.length !== d.append.baseCount ||
          cp.batch.ids.length !== total ||
          cp.pageIds.some((pid, i) => cp.batch?.ids[i] !== pid)))
    ) {
      throw new Error(verifyMessage);
    }
    const verifyPages = async (tx: Prisma.TransactionClient, inserting = false) => {
      const pages = await pageState(tx, { ...where, chapterId });
      const expected = inserting ? cp.pageIds.slice(0, -1) : cp.pageIds;
      if (
        !sameBase(pages, base) ||
        (d.append && expected.some((_, i) => cp.pageVersions[i + 1] !== pages[base.length + i]?.updatedAt))
      ) {
        throw new Error("Trang đã thay đổi. Hãy kiểm tra lại phần nối.");
      }
      assertPageMembership(
        expected,
        pages.slice(base.length).map((p) => p.id)
      );
    };
    await verifyPages(prisma);
    let page: Awaited<ReturnType<typeof drawPage>>;
    if (Object.keys(cp.scriptsByPage).length < total) await unloadLocalComicRenderer(true);
    await runChapterPhases(cp, total, {
      script: async (n) => {
        checkShutdown();
        await save({
          stageMessage: d.append
            ? `${formatAppendProgressVi(base.length, cp.pageIds.length, total)} · Kịch bản ${n}/${total}`
            : `Viết kịch bản trang ${n}/${total}`,
        });
        return scriptPage(d, cp, n, () => {
          local = true;
        }, cast);
      },
      saveScript: (n) => save({ resultJson: snapshot(), progressPct: Math.floor((15 * n) / total) }),
      release: async () => {
        if (local) await releaseChapterModel();
      },
      render: async (n, upgrade) => {
        if (!upgrade && b.review && !cp.authorReviewed) {
          cp.reviewToken = randomUUID();
          await save({resultJson:snapshot()});
          throw new Error("Mở hàng đợi để đối chiếu và duyệt kịch bản trước khi vẽ.");
        }
        checkShutdown();
        cp.currentSceneIndex = cp.scriptsByPage[n].panels[0].scene;
        const targetId = upgrade
          ? cp.pageIds[cp.completedPageNumbers.indexOf(n)]
          : cp.batch?.ids[n - 1] ?? cp.slotIds?.[n - 1] ?? randomUUID();
        if (upgrade && cp.batch && cp.batch.base.some((bp) => bp.id === targetId)) {
          throw new Error("Không được nâng cấp Hero lên trang nền của đợt trước.");
        }
        const stageMessage = d.append
          ? upgrade
            ? `Nâng nét trang ${base.length + n}/${base.length + total}`
            : formatAppendProgressVi(base.length, cp.pageIds.length, total)
          : `${d.formatPreset === "manga_monthly_batched" ? `Đợt ${Math.ceil(n / 10)}/4 · ` : ""}${
              upgrade ? "Nâng nét" : "Vẽ"
            } trang ${n}/${total}`;
        const reportStage = (stage?: string) => {
          checkShutdown();
          return save({ status: "RENDERING", stageMessage: stage ? stageMessage + " · " + stage : stageMessage });
        };
        await reportStage("Chờ GPU");
        if (upgrade) {
          const current = await prisma.studioComicPage.findFirstOrThrow({
            where: { ...where, chapterId, id: targetId },
            select: { updatedAt: true },
          });
          assertUpgradeVersion(cp.pageVersions[n], current.updatedAt);
        }
        const staged = cp.staged;
        if (staged && staged.index === n && staged.upgrade === upgrade) {
          page = staged.page;
          await validateStudioImage(page.composedImageUrl, userId);
          await reportStage("Đã ghép trang · Đang lưu");
        } else {
          page = await drawPage(d, cp, n, userId, cast, upgrade, reportStage, targetId, projectLedger);
          cp.staged = { index: n, upgrade, page };
          await save({ resultJson: snapshot(), stageMessage: stageMessage + " · Đã ghép trang · Đang lưu" });
        }
        if (!upgrade && d.renderMode === "hybrid_draft_hero" && cp.heroPageNumbers.includes(n)) {
          if (!cp.upgradedHeroPages.includes(n)) cp.upgradedHeroPages.push(n);
        }
        return targetId;
      },
      commit: async (n, upgrade) => {
        const pageId = cp.pageIds[cp.completedPageNumbers.indexOf(n)];
        committing = true;
        try {
          await prisma.$transaction(async (tx) => {
            await lockProject(tx, projectId);
            await save({ updatedAt: new Date() }, tx);
            await verifyPages(tx, !upgrade);
            await validateStudioImage(page.composedImageUrl, userId);
            cp.staged = undefined;
            const filter = { ...where, chapterId };
            if (upgrade) {
              if (cp.batch && cp.batch.base.some((bp) => bp.id === pageId)) {
                throw new Error("Không được nâng cấp Hero lên trang nền.");
              }
              const previous = await tx.studioComicPage.findUniqueOrThrow({
                where: { id: pageId, ...filter },
              });
              assertUpgradeVersion(cp.pageVersions[n], previous.updatedAt);
              const oldPayload = JSON.parse(previous.panelsJson);
              const { previousSnapshot: _old, ...oldPage } = oldPayload;
              void _old;
              const panelsJson = JSON.stringify({
                ...JSON.parse(page.panelsJson),
                version: 3,
                previousSnapshot: {
                  ...oldPage,
                  title: previous.title,
                  layoutTemplate: previous.layoutTemplate,
                  composedImageUrl: previous.composedImageUrl,
                  savedAt: previous.updatedAt.toISOString(),
                },
              });
              const changed = await tx.studioComicPage.update({
                where: { id: pageId, ...filter, updatedAt: previous.updatedAt },
                data: { ...page, panelsJson },
              });
              cp.pageVersions[n] = changed.updatedAt.toISOString();
              if (n === 1 && !d.append) {
                await tx.studioProject.updateMany({
                  where: { id: projectId, userId, coverUrl: previous.composedImageUrl },
                  data: { coverUrl: page.composedImageUrl },
                });
              }
            } else {
              const last = await tx.studioComicPage.aggregate({ where, _max: { pageNumber: true } });
              const assignedProjectPageNum = (last._max.pageNumber || 0) + 1;
              const created = await tx.studioComicPage.create({
                data: {
                  ...filter,
                  ...page,
                  id: pageId,
                  pageNumber: assignedProjectPageNum,
                  chapterNumber: chapter.chapterNumber,
                  status: "RENDERED",
                },
              });
              cp.pageVersions[n] = created.updatedAt.toISOString();
              if (cp.batch) {
                cp.batch.sourceOffset = Math.round((n / total) * cp.batch.instructionLength);
                cp.batch.slots[n] = {
                  batchIndex: n,
                  chapterPageNumber: base.length + n,
                  projectPageNumber: assignedProjectPageNum,
                };
                cp.batch.lastContext = {
                  lastPageSummaryVi: cp.scriptsByPage[n].summary,
                  rollingSummaries: cp.completedPageNumbers
                    .slice(-5)
                    .map((k) => cp.scriptsByPage[k]?.summary)
                    .filter(Boolean),
                  totalChapterPages: base.length + cp.pageIds.length,
                };
              }
            }
            const nextStageMsg = d.append && !upgrade
              ? formatAppendProgressVi(base.length, cp.pageIds.length, total)
              : undefined;
            await save(
              {
                progressPct: Math.min(99, 15 + Math.floor((cp.pageIds.length / total) * 85)),
                ...(nextStageMsg ? { stageMessage: nextStageMsg } : {}),
                resultJson: snapshot(),
              },
              tx
            );
            const existingChapterRow = await tx.studioComicChapter.findUnique({
              where: { id: chapterId },
              select: { continuityLedgerJson: true },
            });
            await tx.studioComicChapter.update({
              where: { id: chapterId, ...where, publishedChapterId: null },
              data: {
                status: "RENDERING",
                ...(n === 1 && !d.append ? { thumbnailUrl: page.composedImageUrl } : {}),
                continuityLedgerJson: upgrade
                  ? undefined
                  : mergeChapterContinuityLedgerJson(existingChapterRow?.continuityLedgerJson, {
                      authorLocks: b.review?.locks,
                      unresolvedHooks: b.review?.mode==="open" ? b.review.hooks : undefined,
                      lastDialogue: cp.completedPageNumbers.slice().reverse()
                        .flatMap(k=>cp.scriptsByPage[k].panels.slice().reverse())
                        .filter(p=>p.dialogue).slice(0,1)
                        .map(p=>[p.speaker,p.dialogue].filter(Boolean).join(": "))[0],
                      lastPageSummaryVi: cp.scriptsByPage[n].summary,
                      rollingContinuityLedger: cp.completedPageNumbers
                        .slice(-5)
                        .map((k) => cp.scriptsByPage[k].summary),
                    }),
              },
            });
            if (n === 1 && !d.append) {
              await tx.studioProject.updateMany({
                where: { id: projectId, userId, coverUrl: null },
                data: { coverUrl: page.composedImageUrl },
              });
            }
          }, TX_OPTS);
        } finally {
          committing = false;
        }
      },
    });
    committing = true;
    try {
      await prisma.$transaction(async (tx) => {
        await lockProject(tx, projectId);
        await verifyPages(tx);
        await save(
          {
            status: "COMPLETED",
            progressPct: 100,
            stageMessage: d.append
              ? `Hoàn tất đợt nối · Đã lưu ${base.length + cp.pageIds.length} trang`
              : "Hoàn tất đợt vẽ",
            resultJson: snapshot(),
          },
          tx
        );
        await tx.studioComicChapter.update({
          where: { id: chapterId, ...where },
          data: { status: "COMPLETED", summaryVi: cp.rollingLedger.at(-1) },
        });
      }, TX_OPTS);
    } finally {
      committing = false;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "Không thể tiếp tục.";
    await prisma.studioRenderJob.updateMany({
      where: owned,
      data: { status: "PAUSED", stageMessage: "Tạm dừng · giữ trang đã lưu", errorMessage: message },
    });
  } finally {
    clearInterval(heartbeat);
  }
}

export function drainChapters(ready: () => Promise<boolean>) {
  return chapterSingleFlight(async () => {
    await recoverChapters();
    while (await ready()) {
      const job = await claim();
      if (!job) break;
      if (job !== "skipped") await execute(job);
    }
  });
}

// Development and single-process installs still start immediately after an explicit mutation.
export function startChapterWorker() {
  if (process.env.LUMINA_MANAGED_WORKER === "1") return;
  void drainChapters(async () => true).catch((e) => console.error("[chapter-worker]", e));
}
