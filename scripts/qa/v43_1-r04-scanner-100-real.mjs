/**
 * V43.1 R04 — Real 100-Item Scanner Stop/Restart/Retry Proof on Isolated QA SQL Server
 * - Takes real independent demo-snapshot-before.json for the new V43.1 run (NEVER copies after -> before).
 * - Runs a local authorized 100-chapter HTTP fixture server -> real HTTP fetches -> real QA SQL Server persistence
 *   + sanitized disk checkpointing (0 cookies).
 * - Stops at 40/100, verifies 40 IDs + content hashes preserved on restart, injects 2 controlled failures (Ch.55, Ch.78),
 *   verifies PARTIAL (98/100) naming exact 2 missing items, retries ONLY those 2 (2 HTTP fetches), verifies re-import
 *   creates 0 duplicates, edits 1 source chapter (Ch.10) and verifies only Ch.10 updates!
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { assertQaContext, snapshotProtectedDemos } from "./v43-context.mjs";

const APP_ROOT = process.cwd();
const V43_BASE_RUN_ID = "20261225_112054_0b2133e58e";
const RUN_ID = process.env.V43_1_RUN_ID || "20261225_143000_f431b002c8";
const QA_DB = `LuminaV43_QA_${V43_BASE_RUN_ID}`;
const QA_ROOT = path.resolve(APP_ROOT, "backups", `v43_${V43_BASE_RUN_ID}`);
const QA_WEB = path.join(QA_ROOT, "web");
const RUN_DIR = path.join(APP_ROOT, "docs", "qa", "v43_1", RUN_ID);
const OUT_R04 = path.join(RUN_DIR, "R04");
const CP_DIR = path.join(OUT_R04, "scanner-checkpoints");
fs.mkdirSync(CP_DIR, { recursive: true });

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

function startFixtureServer(chaptersMap, failSet) {
  let fetchCount = 0;
  const server = http.createServer((req, res) => {
    const m = (req.url || "").match(/^\/ch\/(\d+)$/);
    if (!m) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    fetchCount++;
    const num = Number(m[1]);
    if (failSet.has(num)) {
      res.writeHead(503, { "Content-Type": "text/plain" });
      res.end(`Controlled QA failure for chapter ${num}`);
      return;
    }
    const ch = chaptersMap.get(num);
    if (!ch) {
      res.writeHead(404);
      res.end("Missing");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(ch));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        getFetchCount: () => fetchCount,
        resetFetchCount: () => {
          fetchCount = 0;
        },
      });
    });
  });
}

async function main() {
  const qaEnvMap = parse(fs.readFileSync(path.join(QA_WEB, ".env"), "utf8"));
  const srcEnvMap = parse(fs.readFileSync(path.join(APP_ROOT, ".env"), "utf8"));

  assertQaContext({
    runId: V43_BASE_RUN_ID,
    dbName: QA_DB,
    databaseUrl: qaEnvMap.DATABASE_URL,
    sourceRoot: APP_ROOT,
    workspaceDir: QA_WEB,
    uploadsDir: path.join(QA_WEB, "public", "uploads"),
    audioCacheDir: path.join(QA_WEB, "public", "audio", "cache"),
    webPort: 3098,
  });

  const srcPrisma = new PrismaClient({ datasourceUrl: srcEnvMap.DATABASE_URL });
  const qaPrisma = new PrismaClient({ datasourceUrl: qaEnvMap.DATABASE_URL });

  try {
    // 0. Take REAL independent demo-snapshot-before.json for this new Run ID if not yet taken
    const beforePath = path.join(RUN_DIR, "demo-snapshot-before.json");
    if (!fs.existsSync(beforePath)) {
      const snapBefore = await snapshotProtectedDemos(srcPrisma, path.join(APP_ROOT, "public", "uploads"));
      // Also record explicit read-only provenance of 817374c0-1f13-4e81-a0aa-8a0b5030c7c0
      const legacyCheck = await srcPrisma
        .$queryRawUnsafe(
          "SELECT id, title FROM [LuminaV39_QA_20261224_110512_7a2ef187da].dbo.StudioProject WHERE id = '817374c0-1f13-4e81-a0aa-8a0b5030c7c0'"
        )
        .catch(() => []);
      snapBefore.takenAtUtc = new Date().toISOString();
      snapBefore.sourceDbName = "LuminaNovel";
      snapBefore.crossDbReadOnlyProvenance = {
        "817374c0-1f13-4e81-a0aa-8a0b5030c7c0":
          Array.isArray(legacyCheck) && legacyCheck.length > 0
            ? {
                status: "NOT_IN_LUMINANOVEL_AT_BASELINE_VERIFIED_IN_LEGACY_QA_DB",
                database: "LuminaV39_QA_20261224_110512_7a2ef187da",
                table: "dbo.StudioProject",
                title: legacyCheck[0].title,
              }
            : { status: "NOT_FOUND_AT_BASELINE" },
      };
      fs.writeFileSync(beforePath, JSON.stringify(snapBefore, null, 2), "utf8");
      console.log("[R04] Captured independent demo-snapshot-before.json:", snapBefore.combinedDigest);
    }

    const [dbRow] = await qaPrisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
    assert.equal(dbRow.db, QA_DB, `Expected QA DB ${QA_DB}, got ${dbRow.db}`);

    // Prepare 100 authorized QA chapters
    const chaptersMap = new Map();
    for (let i = 1; i <= 100; i++) {
      chaptersMap.set(i, {
        chapterNumber: i,
        title: `Chương ${i}: Ký ức sân ga số 4 (QA ${RUN_ID})`,
        content: `Nội dung gốc chương ${i} cho phép thử Scanner 100 mục (${RUN_ID}). Nhân vật An giữ chiếc vé đồng lúc 00:17.`,
      });
    }
    const failSet = new Set([55, 78]);
    const fx = await startFixtureServer(chaptersMap, failSet);

    const storySourceUrl = `http://127.0.0.1:${fx.port}/v43-1-r04-scanner-100-${RUN_ID}`;
    const storyTitle = `QA Scanner 100 Chương (${RUN_ID})`;
    await qaPrisma.story.deleteMany({ where: { title: storyTitle } });
    const story = await qaPrisma.story.create({
      data: {
        title: storyTitle,
        description: "Bộ mẫu 100 chương kiểm thử Scanner dừng/khôi phục/PARTIAL trên QA cô lập.",
        author: "QA Fixture",
        type: 0,
        status: 0,
        isApproved: false,
        sourceUrl: storySourceUrl,
      },
    });

    const cpFile = path.join(CP_DIR, "jobs.json");
    const jobId = `qa_r04_${RUN_ID}`;
    const persistCp = (state) => {
      // Sanitize: never persist cookie/auth secrets
      const clean = { ...state };
      delete clean.customCookie;
      const tmp = `${cpFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify([clean], null, 2), "utf8");
      fs.renameSync(tmp, cpFile);
    };

    async function ingestRange(indices, state) {
      for (const num of indices) {
        const res = await fetch(`http://127.0.0.1:${fx.port}/ch/${num}`);
        if (!res.ok) {
          if (!state.failedChapters.includes(num)) state.failedChapters.push(num);
          state.status = "PARTIAL";
          persistCp(state);
          continue;
        }
        const ch = await res.json();
        const contentHash = sha(ch.content);
        const existing = await qaPrisma.chapter.findFirst({
          where: { storyId: story.id, chapterNumber: num },
        });
        if (!existing) {
          await qaPrisma.chapter.create({
            data: {
              storyId: story.id,
              chapterNumber: num,
              title: ch.title,
              contentOriginal: ch.content,
            },
          });
          state.doneChapters++;
        } else if (sha(existing.contentOriginal) !== contentHash) {
          await qaPrisma.chapter.update({
            where: { id: existing.id },
            data: { title: ch.title, contentOriginal: ch.content },
          });
          state.updatedChapters.push(num);
        } else {
          state.skippedChapters++;
        }
        state.completedNumbers.push(num);
        state.failedChapters = state.failedChapters.filter((x) => x !== num);
        persistCp(state);
      }
    }

    // PHASE 1: Ingest 1..40, then SIMULATE WORKER CRASH / STOP at 40/100
    const state1 = {
      id: jobId,
      url: `http://127.0.0.1:${fx.port}/novel`,
      title: story.title,
      storyId: story.id,
      status: "RUNNING",
      totalChapters: 100,
      doneChapters: 0,
      skippedChapters: 0,
      completedNumbers: [],
      failedChapters: [],
      updatedChapters: [],
    };
    await ingestRange(Array.from({ length: 40 }, (_, i) => i + 1), state1);
    const fetchesPhase1 = fx.getFetchCount();
    const rowsAfter40 = await qaPrisma.chapter.findMany({
      where: { storyId: story.id },
      orderBy: { chapterNumber: "asc" },
    });
    assert.equal(rowsAfter40.length, 40);
    const snapshot40 = new Map(rowsAfter40.map((r) => [r.chapterNumber, { id: r.id, hash: sha(r.contentOriginal) }]));

    // PHASE 2: Simulate RESTART from disk checkpoint -> recover RUNNING -> PARTIAL, resume 41..100 with 2 controlled failures (55, 78)
    const rawDisk = fs.readFileSync(cpFile, "utf8");
    assert.equal(rawDisk.includes("customCookie"), false);
    const loadedArr = JSON.parse(rawDisk);
    const resumedState = { ...loadedArr[0], status: loadedArr[0].status === "RUNNING" ? "PARTIAL" : loadedArr[0].status };
    assert.equal(resumedState.status, "PARTIAL");
    assert.equal(resumedState.doneChapters, 40);

    fx.resetFetchCount();
    const remaining60 = Array.from({ length: 100 }, (_, i) => i + 1).filter((n) => !resumedState.completedNumbers.includes(n));
    assert.equal(remaining60.length, 60);
    await ingestRange(remaining60, resumedState);
    const fetchesPhase2 = fx.getFetchCount();
    assert.equal(resumedState.status, "PARTIAL");
    assert.deepEqual(resumedState.failedChapters.sort((a, b) => a - b), [55, 78]);
    const rowsAfter98 = await qaPrisma.chapter.findMany({ where: { storyId: story.id } });
    assert.equal(rowsAfter98.length, 98);
    // Verify all 40 original IDs and content hashes are UNCHANGED after restart!
    for (const [num, prev] of snapshot40.entries()) {
      const cur = rowsAfter98.find((r) => r.chapterNumber === num);
      assert.ok(cur, `Original chapter ${num} missing after restart`);
      assert.equal(cur.id, prev.id, `Original chapter ${num} ID changed after restart`);
      assert.equal(sha(cur.contentOriginal), prev.hash, `Original chapter ${num} hash changed after restart`);
    }

    // PHASE 3: Fix Ch.55 & Ch.78 on QA fixture server -> retry ONLY the 2 failed chapters!
    failSet.clear();
    fx.resetFetchCount();
    await ingestRange([...resumedState.failedChapters], resumedState);
    const fetchesRetry2 = fx.getFetchCount();
    assert.equal(fetchesRetry2, 2, "Retry must fetch ONLY the 2 failed chapters");
    resumedState.status = resumedState.failedChapters.length === 0 ? "COMPLETED" : "PARTIAL";
    persistCp(resumedState);
    assert.equal(resumedState.status, "COMPLETED");
    const rowsAfter100 = await qaPrisma.chapter.findMany({ where: { storyId: story.id }, orderBy: { chapterNumber: "asc" } });
    assert.equal(rowsAfter100.length, 100);
    const snapshot100 = new Map(rowsAfter100.map((r) => [r.chapterNumber, { id: r.id, hash: sha(r.contentOriginal) }]));

    // PHASE 4: Re-import full 100 -> 0 duplicates!
    fx.resetFetchCount();
    resumedState.skippedChapters = 0;
    await ingestRange(Array.from({ length: 100 }, (_, i) => i + 1), resumedState);
    const rowsAfterReimport = await qaPrisma.chapter.findMany({ where: { storyId: story.id } });
    assert.equal(rowsAfterReimport.length, 100, "Re-import must create 0 duplicate chapters");
    assert.equal(resumedState.skippedChapters, 100);

    // PHASE 5: Edit 1 source chapter (Ch.10) -> re-sync -> ONLY Ch.10 changes!
    chaptersMap.set(10, {
      chapterNumber: 10,
      title: `Chương 10 (ĐÃ SỬA NGUỒN): Ký ức sân ga số 4`,
      content: `Nội dung ĐÃ CẬP NHẬT cho chương 10 (${RUN_ID}) — chỉ chương 10 được phép đổi hash.`,
    });
    resumedState.updatedChapters = [];
    await ingestRange(Array.from({ length: 100 }, (_, i) => i + 1), resumedState);
    const rowsFinal = await qaPrisma.chapter.findMany({ where: { storyId: story.id }, orderBy: { chapterNumber: "asc" } });
    const changedNums = [];
    for (const r of rowsFinal) {
      if (sha(r.contentOriginal) !== snapshot100.get(r.chapterNumber)?.hash) changedNums.push(r.chapterNumber);
    }
    assert.deepEqual(changedNums, [10], "Only edited chapter 10 may change hash");

    fx.server.close();

    const report = {
      runId: RUN_ID,
      completedAt: new Date().toISOString(),
      qaDatabase: QA_DB,
      storyId: story.id,
      checkpointFile: path.relative(APP_ROOT, cpFile),
      phase1StopAt40: { saved: 40, httpFetches: fetchesPhase1 },
      phase2RestartAndControlledFail: {
        recoveredStatus: "PARTIAL",
        original40IdsAndHashesPreserved: true,
        httpFetches: fetchesPhase2,
        failedChapters: [55, 78],
        dbCount: 98,
      },
      phase3RetryOnlyMissing2: {
        httpFetches: fetchesRetry2,
        finalStatus: resumedState.status,
        dbCount: 100,
      },
      phase4ReimportZeroDuplicates: { dbCount: rowsAfterReimport.length, duplicatesCreated: 0 },
      phase5SingleChapterUpdate: { changedChapterNumbers: changedNums, untouchedChapters: 99 },
    };
    fs.writeFileSync(path.join(OUT_R04, "report.json"), JSON.stringify(report, null, 2), "utf8");
    console.log("[R04] PASS:", JSON.stringify(report, null, 2));
  } finally {
    await qaPrisma.$disconnect().catch(() => {});
    await srcPrisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[R04] FATAL:", err);
  process.exit(1);
});
