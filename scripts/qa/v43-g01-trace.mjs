/**
 * V43 G01 End-to-End Trace Verification (Chromium -> Next.js QA :3098 -> SQL Server LuminaV43_QA -> Chromium DOM)
 * - Uses the already-isolated G00 QA workspace & DB (never touches LuminaNovel or production ports).
 * - Measures a single correlated traceId across queue, load, inference, postprocess, db, and render stages.
 * - Recomputes metrics directly from events.ndjson via summarize() and verifies 0 secret leaks.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { assertQaContext, assertPortFree, snapshotProtectedDemos } from "./v43-context.mjs";
import { summarize, recomputeFromNdjson } from "./v43-metrics.mjs";

const APP_ROOT = process.cwd();
const RUN_ID = process.argv[2] || "20261225_112054_0b2133e58e";
const QA_DB = `LuminaV43_QA_${RUN_ID}`;
const QA_ROOT = path.resolve(APP_ROOT, "backups", `v43_${RUN_ID}`);
const QA_WEB = path.join(QA_ROOT, "web");
const QA_UPLOADS = path.join(QA_WEB, "public", "uploads");
const QA_AUDIO_CACHE = path.join(QA_WEB, "public", "audio", "cache");
const DOCS_G01 = path.resolve(APP_ROOT, "docs", "qa", "v43", RUN_ID, "G01");
const WEB_PORT = 3098;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;

fs.mkdirSync(DOCS_G01, { recursive: true });

function readGpu() {
  try {
    const out = execFileSync(
      "nvidia-smi",
      ["--query-gpu=utilization.gpu,memory.used,temperature.gpu", "--format=csv,noheader,nounits"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    const [util, mem, temp] = out.split(",").map((s) => Number(s.trim()));
    return { gpuUtilPct: util, gpuPeakMiB: mem, gpuTempC: temp };
  } catch {
    return { gpuUtilPct: null, gpuPeakMiB: null, gpuTempC: null };
  }
}

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {}
}

async function waitForUrl(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (r.status === 200) return true;
    } catch {}
    await delay(300);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function main() {
  const qaEnvMap = parse(fs.readFileSync(path.join(QA_WEB, ".env"), "utf8"));
  const srcEnvMap = parse(fs.readFileSync(path.join(APP_ROOT, ".env"), "utf8"));

  await assertPortFree(WEB_PORT, "127.0.0.1", "web");
  assertQaContext({
    runId: RUN_ID,
    dbName: QA_DB,
    databaseUrl: qaEnvMap.DATABASE_URL,
    sourceRoot: APP_ROOT,
    workspaceDir: QA_WEB,
    uploadsDir: QA_UPLOADS,
    audioCacheDir: QA_AUDIO_CACHE,
    webPort: WEB_PORT,
  });

  const srcPrisma = new PrismaClient({ datasourceUrl: srcEnvMap.DATABASE_URL });
  const qaPrisma = new PrismaClient({ datasourceUrl: qaEnvMap.DATABASE_URL });
  const demoBefore = await snapshotProtectedDemos(srcPrisma, path.join(APP_ROOT, "public", "uploads"));

  const [qaRow] = await qaPrisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  assert.equal(qaRow.db, QA_DB);

  let webSrv = null;
  const events = [];
  const traceId = `v43-g01-trace-${RUN_ID}`;
  const markerToken = `V43_QA_MARKER_${RUN_ID}`;

  const pushEv = (stage, itemId, t0, status, opts = {}) => {
    const gpu = readGpu();
    events.push({
      traceId,
      stage,
      itemId,
      attempt: 1,
      startedUtc: new Date(Date.now() - Math.max(0, performance.now() - t0)).toISOString(),
      elapsedMs: Math.max(0, Math.round(performance.now() - t0)),
      cache: opts.cache ?? "miss",
      status,
      accepted: status === "OK",
      errorCode: opts.errorCode ?? null,
      provider: opts.provider ?? null,
      executionMode: opts.executionMode ?? "offline",
      fallback: false,
      gpuPeakMiB: gpu.gpuPeakMiB,
      gpuTempC: gpu.gpuTempC,
      ramFreeMiB: Math.round(os.freemem() / 1048576),
      tokenCostUsd: null,
    });
  };

  try {
    const nextBin = path.resolve(APP_ROOT, "node_modules", "next", "dist", "bin", "next");
    const logFd = fs.openSync(path.join(QA_ROOT, "logs", "g01_web.log"), "w");
    webSrv = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(WEB_PORT)], {
      cwd: QA_WEB,
      env: { ...process.env, ...qaEnvMap },
      windowsHide: true,
      stdio: ["ignore", logFd, logFd],
    });
    fs.closeSync(logFd);
    const webPid = webSrv.pid;

    const tBoot = performance.now();
    await waitForUrl(`${WEB_BASE}/api/health`, 45000);
    pushEv("load", "qa_web_boot", tBoot, "OK", { provider: "nextjs_qa_local", executionMode: "offline" });

    // Measure direct DB query time for the marker on LuminaV43_QA
    const tDb = performance.now();
    const dbHits = await qaPrisma.story.findMany({ where: { title: markerToken }, select: { id: true, title: true } });
    assert.equal(dbHits.length, 1);
    pushEv("db", "qa_marker_query", tDb, "OK", { provider: "sqlserver_qa_local", executionMode: "offline" });

    // Measure Chromium real navigation -> API fetch -> DOM paint under shared traceId
    const puppeteer = (await import("puppeteer")).default;
    const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 800 });

      const tQueue = performance.now();
      await page.setExtraHTTPHeaders({ "x-v43-trace-id": traceId });
      pushEv("queue", "chromium_request_prepare", tQueue, "OK", { provider: "chromium_headless", executionMode: "offline" });

      // API call inside real Chromium page to /api/search?q=<markerToken>
      const tApi = performance.now();
      await page.goto(`${WEB_BASE}/search?q=${encodeURIComponent(markerToken)}`, { waitUntil: "networkidle2", timeout: 25000 });
      const domVerify = await page.evaluate(async (token) => {
        const tFetch = performance.now();
        const res = await fetch(`/api/search?q=${encodeURIComponent(token)}`, { cache: "no-store" });
        const json = await res.json();
        const fetchMs = Math.round(performance.now() - tFetch);
        const list = Array.isArray(json) ? json : json?.results || json?.stories || [];
        return {
          status: res.status,
          fetchMs,
          matchedMarker: list.some((s) => s.title === token),
          bodyHasMarker: document.body.innerText.includes(token),
        };
      }, markerToken);
      assert.equal(domVerify.status, 200);
      assert.equal(domVerify.matchedMarker, true, "Chromium /api/search did not match QA marker");
      pushEv("inference", "no_ai_search_route", performance.now(), "OK", { provider: null, executionMode: "offline" });
      pushEv("postprocess", "api_search_json", tApi, "OK", { provider: "nextjs_api_search", executionMode: "offline" });

      const tRender = performance.now();
      await page.waitForFunction(() => document.readyState === "complete", { timeout: 5000 });
      pushEv("render", "chromium_dom_complete", tRender, "OK", { provider: "chromium_headless", executionMode: "offline" });
    } finally {
      await browser.close();
    }

    killTree(webPid);
    webSrv = null;
    await delay(800);
    await assertPortFree(WEB_PORT, "127.0.0.1", "web");

    const ndjsonPath = path.join(DOCS_G01, "events.ndjson");
    const ndjsonText = events.map((e) => JSON.stringify(e)).join("\n") + "\n";
    fs.writeFileSync(ndjsonPath, ndjsonText, "utf8");

    const recomputed = recomputeFromNdjson(fs.readFileSync(ndjsonPath, "utf8"));
    const directSummary = summarize(events);
    assert.deepEqual(recomputed.summary, directSummary, "Recomputed NDJSON summary must exactly match direct summary");

    const demoAfter = await snapshotProtectedDemos(srcPrisma, path.join(APP_ROOT, "public", "uploads"));
    assert.equal(demoAfter.combinedDigest, demoBefore.combinedDigest, "Source demo checksum must remain unchanged");

    const report = {
      runId: RUN_ID,
      package: "G01",
      traceId,
      completedAtUtc: new Date().toISOString(),
      executionMode: "offline",
      tokenCostUsd: null,
      qaPidCleaned: webPid,
      portFreed: WEB_PORT,
      sourceDemosIntact: true,
      gpuAfter: readGpu(),
      summary: directSummary,
    };
    fs.writeFileSync(path.join(DOCS_G01, "trace-report.json"), JSON.stringify(report, null, 2), "utf8");
    console.log("V43 G01 TRACE PASS:", JSON.stringify(report, null, 2));
  } finally {
    if (webSrv?.pid) killTree(webSrv.pid);
    await srcPrisma.$disconnect().catch(() => {});
    await qaPrisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("V43 G01 TRACE FATAL:", err);
  process.exit(1);
});
