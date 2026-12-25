/**
 * V43 G00 Isolated QA Bootstrap & Baseline Gate Runner
 * - Strictly READ-ONLY against source DB `LuminaNovel` (COPY_ONLY backup + demo SHA-256 snapshot).
 * - Creates isolated SQL Server DB `LuminaV43_QA_<runId>` verified via `SELECT DB_NAME()`.
 * - Creates isolated QA workspace `backups/v43_<runId>/web` with its own `.env`, `public/uploads`,
 *   empty `public/audio/cache`, and isolated `.next` build.
 * - Runs all mandatory V43 baseline gates in the QA workspace, verifies live QA web on `:3098`
 *   reads a QA-only DB marker absent from `LuminaNovel`, verifies real Chromium renders cleanly,
 *   cleans up all QA PIDs, verifies protected demos SHA-256 unchanged, and writes G00 artifacts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomBytes, createHash } from "node:crypto";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import {
  assertQaContext,
  assertPortFree,
  snapshotProtectedDemos,
  PROTECTED_DEMO_IDS,
} from "./v43-context.mjs";

const APP_ROOT = process.cwd();
const RUN_ID = process.argv[2];
assert.match(RUN_ID ?? "", /^\d{8}_\d{6}_[a-f0-9]{10}$/, "Usage: node scripts/qa/v43-g00-bootstrap.mjs <runId>");

const QA_DB = `LuminaV43_QA_${RUN_ID}`;
const QA_ROOT = path.resolve(APP_ROOT, "backups", `v43_${RUN_ID}`);
const QA_WEB = path.join(QA_ROOT, "web");
const QA_UPLOADS = path.join(QA_WEB, "public", "uploads");
const QA_AUDIO_CACHE = path.join(QA_WEB, "public", "audio", "cache");
const QA_BUILD_DIR = path.join(QA_WEB, ".next");
const QA_LOGS = path.join(QA_ROOT, "logs");
const DOCS_G00 = path.resolve(APP_ROOT, "docs", "qa", "v43", RUN_ID, "G00");
const WEB_PORT = 3098;
const AI_PORT = 8099;
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`;
const AI_BASE = `http://127.0.0.1:${AI_PORT}`;

fs.mkdirSync(DOCS_G00, { recursive: true });
fs.mkdirSync(QA_LOGS, { recursive: true });

const eventsPath = path.join(DOCS_G00, "events.ndjson");
const traceId = `v43-g00-${RUN_ID}`;

function readGpuMetrics() {
  try {
    const out = execFileSync(
      "nvidia-smi",
      ["--query-gpu=utilization.gpu,memory.used,temperature.gpu", "--format=csv,noheader,nounits"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    const [util, mem, temp] = out.split(",").map((s) => Number(s.trim()));
    return { gpuUtilPct: Number.isFinite(util) ? util : null, gpuPeakMiB: Number.isFinite(mem) ? mem : null, gpuTempC: Number.isFinite(temp) ? temp : null };
  } catch {
    return { gpuUtilPct: null, gpuPeakMiB: null, gpuTempC: null };
  }
}

function logEvent(stage, itemId, startedMs, status, extra = {}) {
  const gpu = readGpuMetrics();
  const ev = {
    traceId,
    stage,
    itemId,
    attempt: extra.attempt ?? 1,
    startedUtc: new Date(Date.now() - (performance.now() - startedMs)).toISOString(),
    elapsedMs: Math.round(performance.now() - startedMs),
    cache: extra.cache ?? "miss",
    status,
    errorCode: extra.errorCode ?? null,
    provider: extra.provider ?? "local_qa",
    gpuPeakMiB: gpu.gpuPeakMiB,
    gpuTempC: gpu.gpuTempC,
    ramFreeMiB: Math.round(os.freemem() / 1048576),
  };
  fs.appendFileSync(eventsPath, JSON.stringify(ev) + "\n", "utf8");
  return ev;
}

function runSqlCmd(statement, db = "master") {
  const res = spawnSync(
    "sqlcmd",
    ["-S", "localhost", "-d", db, "-E", "-C", "-b", "-l", "10", "-t", "300", "-h", "-1", "-W", "-Q", "SET NOCOUNT ON; " + statement],
    { encoding: "utf8", windowsHide: true }
  );
  if (res.status !== 0) {
    throw new Error(`sqlcmd failed (${res.status}): ${(res.stderr || res.stdout || "").trim().slice(0, 400)}`);
  }
  return (res.stdout || "").trim();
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
    await delay(400);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

function runGate(name, command, args, cwd, env, opts = {}) {
  const t0 = performance.now();
  const logFile = path.join(QA_LOGS, `${name}.log`);
  const fd = fs.openSync(logFile, "w");
  const res = spawnSync(command, args, {
    cwd,
    env,
    shell: Boolean(opts.shell),
    windowsHide: true,
    stdio: ["ignore", fd, fd],
  });
  fs.closeSync(fd);
  const elapsedMs = Math.round(performance.now() - t0);
  const content = fs.readFileSync(logFile, "utf8");
  const tailLines = content.trim().split(/\r?\n/).slice(-12);
  logEvent("gate", name, t0, res.status === 0 ? "OK" : "FAIL", {
    errorCode: res.status === 0 ? null : `EXIT_${res.status}`,
  });
  console.log(`[GATE] ${name}: exit=${res.status} (${elapsedMs}ms)`);
  return {
    name,
    command: [command, ...args].join(" "),
    exitCode: res.status,
    elapsedMs,
    logPath: logFile,
    tail: tailLines,
  };
}

async function main() {
  const tTotal = performance.now();
  const envConfig = parse(fs.readFileSync(path.join(APP_ROOT, ".env"), "utf8"));
  const srcDbUrl = envConfig.DATABASE_URL;
  assert.match(srcDbUrl, /;database=LuminaNovel(?=;|$)/i, "Source DATABASE_URL must target LuminaNovel");
  const qaDbUrl = srcDbUrl.replace(/;database=LuminaNovel(?=;|$)/i, `;database=${QA_DB}`);

  // 1. Pre-verify ports & context before ANY disk or DB write
  await assertPortFree(WEB_PORT, "127.0.0.1", "web");
  await assertPortFree(AI_PORT, "127.0.0.1", "ai");

  const preCtx = assertQaContext({
    runId: RUN_ID,
    dbName: QA_DB,
    databaseUrl: qaDbUrl,
    sourceRoot: APP_ROOT,
    workspaceDir: QA_WEB,
    uploadsDir: QA_UPLOADS,
    audioCacheDir: QA_AUDIO_CACHE,
    buildDir: QA_BUILD_DIR,
    webPort: WEB_PORT,
    aiPort: AI_PORT,
  });
  console.log("Verified QA pre-context:", preCtx.dbName, preCtx.workspaceDir);

  const srcPrisma = new PrismaClient({ datasourceUrl: srcDbUrl });
  let qaPrisma = null;
  let webSrv = null;
  let aiSrv = null;
  const gates = [];

  try {
    // 2. Read-only snapshot of 3 protected demos on source DB BEFORE anything else
    const tSnapBefore = performance.now();
    const [srcCheck] = await srcPrisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
    assert.equal(srcCheck.db, "LuminaNovel");
    const demoBefore = await snapshotProtectedDemos(srcPrisma, path.join(APP_ROOT, "public", "uploads"));
    fs.writeFileSync(path.join(DOCS_G00, "demo-snapshot-before.json"), JSON.stringify(demoBefore, null, 2), "utf8");
    logEvent("snapshot_before", "protected_demos", tSnapBefore, "OK");
    console.log("Source demo snapshot BEFORE:", demoBefore.combinedDigest, "childIds:", demoBefore.protectedChildIds.length);

    // Also verify assertQaContext rejects every real protected demo child ID
    for (const sampleChild of demoBefore.protectedChildIds.slice(0, 5)) {
      assert.throws(() =>
        assertQaContext({
          runId: RUN_ID,
          dbName: QA_DB,
          databaseUrl: qaDbUrl,
          sourceRoot: APP_ROOT,
          workspaceDir: QA_WEB,
          uploadsDir: QA_UPLOADS,
          webPort: WEB_PORT,
          targetId: sampleChild,
          protectedChildIds: demoBefore.protectedChildIds,
        })
      );
    }

    // 3. Create isolated SQL Server QA DB via COPY_ONLY backup + CHECKSUM restore + DBCC CHECKDB
    const tDb = performance.now();
    const existingDb = runSqlCmd(`SELECT CASE WHEN DB_ID(N'${QA_DB}') IS NULL THEN 'MISSING' ELSE 'EXISTS' END`);
    if (existingDb === "MISSING") {
      const bakFile = `LuminaNovel_v43_${RUN_ID}.bak`;
      console.log(`Creating COPY_ONLY backup ${bakFile} and restoring ${QA_DB}...`);
      runSqlCmd(`
        DECLARE @bak nvarchar(4000) = N'${bakFile}',
                @mdf nvarchar(4000) = CONVERT(nvarchar(3900), SERVERPROPERTY('InstanceDefaultDataPath')) + N'${QA_DB}.mdf',
                @ldf nvarchar(4000) = CONVERT(nvarchar(3900), SERVERPROPERTY('InstanceDefaultLogPath')) + N'${QA_DB}_log.ldf';
        IF DB_ID(N'LuminaNovel') IS NULL THROW 51000, 'Missing source LuminaNovel', 1;
        IF DB_ID(N'${QA_DB}') IS NOT NULL THROW 51001, 'QA DB already exists', 1;
        BACKUP DATABASE [LuminaNovel] TO DISK = @bak WITH COPY_ONLY, CHECKSUM;
        RESTORE VERIFYONLY FROM DISK = @bak WITH CHECKSUM;
        RESTORE DATABASE [${QA_DB}] FROM DISK = @bak WITH CHECKSUM,
          MOVE N'LuminaNovel' TO @mdf,
          MOVE N'LuminaNovel_log' TO @ldf,
          RECOVERY;
        DBCC CHECKDB ([${QA_DB}]) WITH NO_INFOMSGS, ALL_ERRORMSGS;
      `);
    } else {
      console.log(`QA DB ${QA_DB} already exists — verifying integrity...`);
      runSqlCmd(`DBCC CHECKDB ([${QA_DB}]) WITH NO_INFOMSGS, ALL_ERRORMSGS;`);
    }
    logEvent("qa_db_restore", QA_DB, tDb, "OK");

    // 4. Verify SELECT DB_NAME() via Prisma on QA DB + verify demos match + insert QA-only marker
    qaPrisma = new PrismaClient({ datasourceUrl: qaDbUrl });
    const [qaCheck] = await qaPrisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
    assertQaContext({
      runId: RUN_ID,
      dbName: QA_DB,
      observedDbName: qaCheck.db,
      databaseUrl: qaDbUrl,
      sourceRoot: APP_ROOT,
      workspaceDir: QA_WEB,
      uploadsDir: QA_UPLOADS,
      webPort: WEB_PORT,
      aiPort: AI_PORT,
    });
    const qaDemoSnap = await snapshotProtectedDemos(qaPrisma, null);
    for (let i = 0; i < demoBefore.demos.length; i++) {
      assert.equal(qaDemoSnap.demos[i].digest, demoBefore.demos[i].digest, `QA demo digest mismatch at ${i}`);
    }

    const markerToken = `V43_QA_MARKER_${RUN_ID}`;
    const srcMarkerCount = await srcPrisma.story.count({ where: { title: markerToken } });
    assert.equal(srcMarkerCount, 0, "Source DB must NOT contain QA marker!");

    const existingMarker = await qaPrisma.story.findFirst({ where: { title: markerToken } });
    if (!existingMarker) {
      await qaPrisma.story.create({
        data: {
          title: markerToken,
          author: "V43 QA Isolation Verifier",
          description: "Synthetic marker proving QA web reads exclusively from isolated LuminaV43_QA database.",
          status: 0,
          type: 0,
          isApproved: true,
        },
      });
    }
    const qaMarkerCount = await qaPrisma.story.count({ where: { title: markerToken } });
    assert.equal(qaMarkerCount, 1, "QA DB must contain exactly 1 QA marker");
    const srcMarkerCountAfter = await srcPrisma.story.count({ where: { title: markerToken } });
    assert.equal(srcMarkerCountAfter, 0, "Source DB still has 0 QA markers after QA insert");
    console.log(`QA DB verified: DB_NAME()=${qaCheck.db}, marker=${markerToken} (QA=1, Source=0)`);

    // 5. Build isolated QA workspace directory (copying current working tree including uncommitted files)
    const tCopy = performance.now();
    if (!fs.existsSync(QA_WEB)) {
      fs.mkdirSync(QA_WEB, { recursive: true });
      const itemsToCopy = [
        "src",
        "prisma",
        "scripts",
        "package.json",
        "package-lock.json",
        "postcss.config.mjs",
        "tsconfig.json",
        "next.config.ts",
        "next-env.d.ts",
        "vitest.config.ts",
        "eslint.config.mjs",
        "public",
      ];
      const srcUploadsAbs = path.resolve(APP_ROOT, "public", "uploads");
      const srcAudioAbs = path.resolve(APP_ROOT, "public", "audio", "cache");
      for (const item of itemsToCopy) {
        const srcPath = path.join(APP_ROOT, item);
        if (!fs.existsSync(srcPath)) continue;
        fs.cpSync(srcPath, path.join(QA_WEB, item), {
          recursive: true,
          filter: (p) => {
            const rp = path.resolve(p);
            return rp !== srcUploadsAbs && rp !== srcAudioAbs;
          },
        });
      }
      // Copy public/uploads as isolated copy (NO junction) & create empty isolated audio cache
      fs.cpSync(srcUploadsAbs, QA_UPLOADS, { recursive: true });
      fs.mkdirSync(QA_AUDIO_CACHE, { recursive: true });

      // Ensure Next.js resolves outputFileTracingRoot cleanly inside QA_WEB
      const nextCfgPath = path.join(QA_WEB, "next.config.ts");
      const nextCfg = fs.readFileSync(nextCfgPath, "utf8");
      if (!nextCfg.includes("outputFileTracingRoot")) {
        fs.writeFileSync(
          nextCfgPath,
          nextCfg.replace("reactStrictMode: true,", "reactStrictMode: true, experimental: { cpus: 2 }, outputFileTracingRoot: process.cwd(),"),
          "utf8"
        );
      }
    }

    const qaHttpToken = randomBytes(12).toString("hex");
    fs.writeFileSync(path.join(QA_WEB, "public", "qa.txt"), qaHttpToken, "utf8");

    const aiSecret = envConfig.AI_SERVICE_SECRET || randomBytes(24).toString("hex");
    const qaEnvText = [
      `DATABASE_URL="${qaDbUrl}"`,
      `NEXTAUTH_URL="${WEB_BASE}"`,
      `NEXTAUTH_SECRET="${randomBytes(32).toString("hex")}"`,
      `AI_SERVICE_URL="${AI_BASE}"`,
      `AI_SERVICE_SECRET="${aiSecret}"`,
      `AI_LOCAL_ONLY="true"`,
      `OLLAMA_BASE_URL="http://127.0.0.1:1"`,
      `LOCAL_COMIC_RENDERER_URL="http://127.0.0.1:1"`,
      `COMIC_RENDERER_WORKERS="http://127.0.0.1:1"`,
      `NEXT_TELEMETRY_DISABLED="1"`,
    ].join("\n") + "\n";
    fs.writeFileSync(path.join(QA_WEB, ".env"), qaEnvText, "utf8");
    logEvent("qa_workspace_setup", QA_WEB, tCopy, "OK");

    // Clean env for isolated QA gates (reusing ancestor node_modules via NODE_PATH / resolution)
    const qaEnv = {
      ...process.env,
      DATABASE_URL: qaDbUrl,
      NEXTAUTH_URL: WEB_BASE,
      NEXTAUTH_SECRET: randomBytes(32).toString("hex"),
      AI_SERVICE_URL: AI_BASE,
      AI_SERVICE_SECRET: aiSecret,
      AI_LOCAL_ONLY: "true",
      OLLAMA_BASE_URL: "http://127.0.0.1:1",
      LOCAL_COMIC_RENDERER_URL: "http://127.0.0.1:1",
      COMIC_RENDERER_WORKERS: "http://127.0.0.1:1",
      NEXT_TELEMETRY_DISABLED: "1",
      PYTHONPYCACHEPREFIX: path.join(QA_ROOT, "pycache"),
    };

    // 6. Run all mandatory baseline gates in isolated QA workspace
    gates.push(runGate("tsc", "npx.cmd", ["tsc", "--noEmit"], QA_WEB, qaEnv, { shell: true }));
    gates.push(runGate("vitest", "npx.cmd", ["vitest", "run"], QA_WEB, qaEnv, { shell: true }));

    const aiPy = path.resolve(APP_ROOT, "ai-service", "venv", "Scripts", "python.exe");
    const aiFiles = fs
      .readdirSync(path.join(APP_ROOT, "ai-service"))
      .filter((f) => f.endsWith(".py"))
      .map((f) => path.join(APP_ROOT, "ai-service", f));
    gates.push(runGate("py_compile_ai", aiPy, ["-m", "py_compile", ...aiFiles], QA_WEB, qaEnv));
    gates.push(
      runGate(
        "py_unittest_ai",
        aiPy,
        ["-m", "unittest", "discover", "-s", path.join(APP_ROOT, "ai-service", "tests"), "-p", "test_*.py"],
        QA_WEB,
        qaEnv
      )
    );

    const comicPy = "D:\\MyLocalAIGateway\\venv_comic\\Scripts\\python.exe";
    gates.push(
      runGate(
        "py_compile_renderer",
        comicPy,
        [
          "-m",
          "py_compile",
          "D:\\MyLocalAIGateway\\comic_renderer\\server.py",
          "D:\\MyLocalAIGateway\\comic_renderer\\face_detector.py",
        ],
        QA_WEB,
        qaEnv
      )
    );

    gates.push(runGate("eslint", "npm.cmd", ["run", "lint"], QA_WEB, qaEnv, { shell: true }));
    gates.push(runGate("next_build", "npm.cmd", ["run", "build"], QA_WEB, qaEnv, { shell: true }));
    gates.push(runGate("git_diff_check", "git", ["diff", "--check"], APP_ROOT, process.env));

    // 7. Launch isolated QA AI (:8099) + QA Web (:3098) and verify marker + Chromium
    const tE2e = performance.now();
    const aiOutFd = fs.openSync(path.join(QA_LOGS, "ai_srv.log"), "w");
    aiSrv = spawn(aiPy, ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(AI_PORT)], {
      cwd: path.join(APP_ROOT, "ai-service"),
      env: { ...qaEnv, AI_SERVICE_SECRET: aiSecret },
      windowsHide: true,
      stdio: ["ignore", aiOutFd, aiOutFd],
    });
    fs.closeSync(aiOutFd);

    const webOutFd = fs.openSync(path.join(QA_LOGS, "web_srv.log"), "w");
    const nextBin = path.resolve(APP_ROOT, "node_modules", "next", "dist", "bin", "next");
    webSrv = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(WEB_PORT)], {
      cwd: QA_WEB,
      env: qaEnv,
      windowsHide: true,
      stdio: ["ignore", webOutFd, webOutFd],
    });
    fs.closeSync(webOutFd);

    const pidRecord = { webPid: webSrv.pid, aiPid: aiSrv.pid, webPort: WEB_PORT, aiPort: AI_PORT };
    console.log("Launched isolated QA servers:", pidRecord);

    await Promise.all([waitForUrl(`${AI_BASE}/health`, 35000), waitForUrl(`${WEB_BASE}/qa.txt`, 45000)]);

    // Verify /qa.txt token
    const gotToken = (await fetch(`${WEB_BASE}/qa.txt`).then((r) => r.text())).trim();
    assert.equal(gotToken, qaHttpToken, "QA /qa.txt token mismatch");

    // Verify /api/health
    const healthRes = await fetch(`${WEB_BASE}/api/health`);
    assert.equal(healthRes.status, 200, "/api/health not 200");

    // Verify QA-only DB marker is served by QA Web (:3098)
    const searchRes = await fetch(`${WEB_BASE}/api/search?q=${encodeURIComponent(markerToken)}`).then((r) => r.json());
    const hits = Array.isArray(searchRes) ? searchRes : searchRes?.results || searchRes?.stories || [];
    assert.ok(
      hits.some((s) => s.title === markerToken),
      `QA web /api/search did not return QA-only DB marker ${markerToken}! Got: ${JSON.stringify(hits).slice(0, 200)}`
    );
    console.log(`PASS: QA Web (${WEB_BASE}) served QA-only DB marker "${markerToken}"!`);

    // Verify real Chromium renders QA web (Desktop 1440x900 + Mobile 390x844, 0 pageErrors)
    const puppeteer = (await import("puppeteer")).default;
    const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
    const pageErrors = [];
    const routesChecked = [];
    try {
      const page = await browser.newPage();
      page.on("pageerror", (e) => pageErrors.push(e.message));
      await page.setViewport({ width: 1440, height: 900 });
      for (const r of ["/", "/create", "/translate", "/studio", "/guide"]) {
        const resp = await page.goto(`${WEB_BASE}${r}`, { waitUntil: "networkidle2", timeout: 25000 });
        assert.ok(resp && resp.status() < 400, `Route ${r} HTTP ${resp?.status()}`);
        routesChecked.push({ route: r, status: resp.status() });
      }
      await page.setViewport({ width: 390, height: 844, isMobile: true });
      await page.goto(`${WEB_BASE}/`, { waitUntil: "networkidle2", timeout: 25000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      assert.equal(overflow, false, "Mobile 390px horizontal overflow on /");
      assert.equal(pageErrors.length, 0, `Chromium pageErrors: ${pageErrors.join(" | ")}`);
    } finally {
      await browser.close();
    }

    const e2eMs = Math.round(performance.now() - tE2e);
    gates.push({
      name: "qa_e2e_marker_and_chromium",
      command: `QA live check ${WEB_BASE} + ${AI_BASE} + Chromium`,
      exitCode: 0,
      elapsedMs: e2eMs,
      detail: { markerToken, routesChecked, pageErrors: pageErrors.length, pidsUsed: pidRecord },
    });
    logEvent("qa_e2e_chromium", "marker_and_routes", tE2e, "OK");

    // 8. Stop QA servers cleanly BEFORE final post-flight checks
    killTree(webSrv.pid);
    killTree(aiSrv.pid);
    webSrv = null;
    aiSrv = null;
    await delay(1000);
    await assertPortFree(WEB_PORT, "127.0.0.1", "web");
    await assertPortFree(AI_PORT, "127.0.0.1", "ai");

    // 9. Verify source protected demos SHA-256 unchanged AFTER full G00 run
    const demoAfter = await snapshotProtectedDemos(srcPrisma, path.join(APP_ROOT, "public", "uploads"));
    fs.writeFileSync(path.join(DOCS_G00, "demo-snapshot-after.json"), JSON.stringify(demoAfter, null, 2), "utf8");
    assert.equal(demoAfter.combinedDigest, demoBefore.combinedDigest, "CRITICAL: Source demo checksum changed!");
    const srcMarkerFinal = await srcPrisma.story.count({ where: { title: markerToken } });
    assert.equal(srcMarkerFinal, 0, "CRITICAL: QA marker leaked into source DB!");

    const gpuAfter = readGpuMetrics();
    const gatesSummary = {
      runId: RUN_ID,
      package: "G00",
      completedAtUtc: new Date().toISOString(),
      totalElapsedMs: Math.round(performance.now() - tTotal),
      qaDbName: QA_DB,
      qaWorkspace: QA_WEB,
      qaMarkerVerified: true,
      sourceDemosIntact: true,
      sourceDemosCombinedDigest: demoAfter.combinedDigest,
      protectedChildIdCount: demoAfter.protectedChildIds.length,
      qaPidsCleaned: [pidRecord.webPid, pidRecord.aiPid],
      portsFreed: [WEB_PORT, AI_PORT],
      gpuAfter,
      gates,
    };
    fs.writeFileSync(path.join(DOCS_G00, "gates.json"), JSON.stringify(gatesSummary, null, 2), "utf8");
    console.log("\n=== V43 G00 BOOTSTRAP & BASELINE COMPLETE ===");
    console.log(JSON.stringify({
      qaDbName: QA_DB,
      sourceDemosIntact: true,
      gpuAfter,
      gateResults: gates.map((g) => ({ name: g.name, exit: g.exitCode, ms: g.elapsedMs })),
    }, null, 2));
  } finally {
    if (webSrv?.pid) killTree(webSrv.pid);
    if (aiSrv?.pid) killTree(aiSrv.pid);
    await srcPrisma.$disconnect().catch(() => {});
    if (qaPrisma) await qaPrisma.$disconnect().catch(() => {});
  }
}

main().catch((err) => {
  console.error("V43 G00 FATAL:", err);
  process.exit(1);
});
