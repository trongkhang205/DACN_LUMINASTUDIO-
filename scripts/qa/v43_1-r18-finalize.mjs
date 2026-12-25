/**
 * V43.1 R01/R18 — Strict Evidence Aggregator & Acceptance Finalizer (ZERO Fabricated Evidence)
 * - Accepts explicit runId and runDir (never hardcodes old run paths).
 * - NEVER fabricates GPU spans (strictly parses real gpu-events.jsonl).
 * - NEVER hardcodes openP0=0 / openP1=0 (strictly parses defects.json ledger; missing => BLOCKED).
 * - NEVER copies demo-snapshot-after.json into demo-snapshot-before.json when before is missing.
 * - Exports `finalizeRunEvidence(opts)` so negative/positive tests exercise BOTH aggregation and evaluation.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { parse } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { snapshotProtectedDemos } from "./v43-context.mjs";
import { evaluateAcceptanceFromRun, summarizeDefectLedger } from "./v43-acceptance.mjs";
import { parseGpuTelemetryJsonl, sampleNvidiaSmi } from "./v43-gpu-telemetry.mjs";

function readJsonSafe(fp) {
  try {
    return JSON.parse(fs.readFileSync(fp, "utf8"));
  } catch {
    return null;
  }
}

function runGate(logDir, name, cmd, args, cwd, shell = false) {
  fs.mkdirSync(logDir, { recursive: true });
  const lp = path.join(logDir, `${name}.log`);
  const t0 = performance.now();
  const fd = fs.openSync(lp, "w");
  const r = spawnSync(cmd, args, {
    cwd,
    env: process.env,
    shell,
    windowsHide: true,
    stdio: ["ignore", fd, fd],
  });
  fs.closeSync(fd);
  const txt = fs.readFileSync(lp, "utf8");
  const mTests = txt.match(/Tests\s+(\d+)\s+passed/i) || txt.match(/Ran\s+(\d+)\s+tests/i);
  return {
    name,
    exitCode: r.status ?? 1,
    elapsedMs: Math.round(performance.now() - t0),
    logPath: lp,
    testsRun: mTests ? Number(mTests[1]) : undefined,
  };
}

/**
 * Aggregates physical evidence inside `runDir` and evaluates GO/NO-GO.
 * Zero synthetic GPU intervals, zero hardcoded P0/P1 counts, zero demoBefore=demoAfter copying.
 */
export async function finalizeRunEvidence(options) {
  const {
    appRoot = process.cwd(),
    runId,
    runDir,
    qaBuildLogPath = null,
    skipLiveGates = false,
    skipDbSnapshot = false,
    expectedSourceHash = null,
    gitHead = null,
  } = options || {};

  if (!runId || !runDir) {
    throw new Error("finalizeRunEvidence requires explicit runId and runDir");
  }
  fs.mkdirSync(path.join(runDir, "R18", "logs"), { recursive: true });
  const logDir = path.join(runDir, "R18", "logs");

  let inv = null;
  if (!expectedSourceHash || !gitHead) {
    inv = JSON.parse(
      execFileSync(process.execPath, [path.join(appRoot, "scripts", "qa", "v43-inventory.mjs")], {
        cwd: appRoot,
        encoding: "utf8",
      })
    );
  }
  const sourceHash = expectedSourceHash || inv.scopedSha256;
  const head = gitHead || inv.head;

  // 1. Gates: either run real technical gates or use existing gates.json (when tested in fixture mode)
  if (!skipLiveGates) {
    const gates = [
      runGate(logDir, "tsc", "npx.cmd", ["tsc", "--noEmit"], appRoot, true),
      runGate(logDir, "vitest", "npx.cmd", ["vitest", "run"], appRoot, true),
      runGate(
        logDir,
        "py_compile",
        path.join(appRoot, "ai-service", "venv", "Scripts", "python.exe"),
        [
          "-m",
          "py_compile",
          ...fs
            .readdirSync(path.join(appRoot, "ai-service"))
            .filter((f) => f.endsWith(".py"))
            .map((f) => path.join(appRoot, "ai-service", f)),
        ],
        appRoot
      ),
      runGate(
        logDir,
        "py_compile_comic",
        "D:\\MyLocalAIGateway\\venv_comic\\Scripts\\python.exe",
        [
          "-m",
          "py_compile",
          "D:\\MyLocalAIGateway\\comic_renderer\\server.py",
          "D:\\MyLocalAIGateway\\comic_renderer\\face_detector.py",
        ],
        appRoot
      ),
      runGate(
        logDir,
        "py_unittest",
        path.join(appRoot, "ai-service", "venv", "Scripts", "python.exe"),
        ["-m", "unittest", "discover", "-s", "ai-service/tests", "-p", "test_*.py"],
        appRoot
      ),
    ];

    if (qaBuildLogPath && fs.existsSync(qaBuildLogPath)) {
      const buf = fs.readFileSync(qaBuildLogPath);
      const txt = (buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le") : buf.toString("utf8")).replace(/\u0000/g, "");
      const ok = txt.includes("Generating static pages") || txt.includes("Compiled successfully") || txt.includes("Route (app)");
      gates.push({ name: "next_build", exitCode: ok ? 0 : 1, logPath: qaBuildLogPath });
    }
    fs.writeFileSync(path.join(runDir, "gates.json"), JSON.stringify({ runId, sourceHash, gates }, null, 2), "utf8");
  }

  // 2. Protected demo snapshot AFTER only — NEVER copy after -> before if before is missing!
  if (!skipDbSnapshot) {
    const srcEnv = parse(fs.readFileSync(path.join(appRoot, ".env"), "utf8"));
    const srcPrisma = new PrismaClient({ datasourceUrl: srcEnv.DATABASE_URL });
    try {
      const demoAfter = await snapshotProtectedDemos(srcPrisma, path.join(appRoot, "public", "uploads"));
      fs.writeFileSync(path.join(runDir, "demo-snapshot-after.json"), JSON.stringify(demoAfter, null, 2), "utf8");
    } finally {
      await srcPrisma.$disconnect().catch(() => {});
    }
  }

  // 3. Defect ledger aggregation — NEVER hardcode openP0=0 / openP1=0!
  const defectsLedgerPath = path.join(runDir, "defects.json");
  const defectsLedger = readJsonSafe(defectsLedgerPath);
  const defectSummary = summarizeDefectLedger(defectsLedger);
  if (defectSummary.ok) {
    fs.writeFileSync(
      path.join(runDir, "findings.json"),
      JSON.stringify(
        {
          runId,
          ledgerStatus: "OK",
          openP0: defectSummary.openP0,
          openP1: defectSummary.openP1,
          openP2: defectSummary.openP2,
          unverifiedClosed: defectSummary.unverifiedClosed,
          findings: defectsLedger.defects,
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(runDir, "findings.md"),
      [
        `# Findings — LuminaNovel V43.1 (${runId})`,
        "",
        `- Open P0: ${defectSummary.openP0}`,
        `- Open P1: ${defectSummary.openP1}`,
        `- Open P2: ${defectSummary.openP2}`,
        `- Unverified closed P0/P1: ${defectSummary.unverifiedClosed.length}`,
        "",
        ...defectsLedger.defects.map((d) => `- **${d.id} (${d.severity}, ${d.status}):** ${d.summary}`),
      ].join("\n") + "\n",
      "utf8"
    );
  } else {
    fs.writeFileSync(
      path.join(runDir, "findings.json"),
      JSON.stringify(
        {
          runId,
          ledgerStatus: "BLOCKED",
          reason: defectSummary.reason,
          openP0: -1,
          openP1: -1,
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(runDir, "findings.md"),
      `# Findings — BLOCKED (${runId})\n\n- Reason: ${defectSummary.reason}\n`,
      "utf8"
    );
  }

  // 4. GPU telemetry summary — strictly from real gpu-events.jsonl (ZERO fabricated numbers!)
  const gpuEventsPath = path.join(runDir, "gpu-events.jsonl");
  const gpuParsed = fs.existsSync(gpuEventsPath)
    ? parseGpuTelemetryJsonl(fs.readFileSync(gpuEventsPath, "utf8"), runId)
    : { ok: false, spans: [], overlaps: [], maxActive: 0, oomCount: 0, errorCount: 0, violations: [{ code: "MISSING_GPU_TELEMETRY", message: "Missing gpu-events.jsonl" }] };

  fs.writeFileSync(
    path.join(runDir, "R18", "gpu-summary.json"),
    JSON.stringify({ runId, ...gpuParsed, gpuAfterCleanup: skipLiveGates ? null : sampleNvidiaSmi() }, null, 2),
    "utf8"
  );

  // 5. Manifest (only write if absent so fixture tests can test tampered manifests too)
  const manifestPath = path.join(runDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    const nowUtc = new Date().toISOString();
    fs.writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          runId,
          package: "R18",
          utc: nowUtc,
          head,
          sourceHash,
          gitHead: head,
          createdAtUtc: nowUtc,
        },
        null,
        2
      ),
      "utf8"
    );
  }

  // 6. Evaluate strictly from physical files on disk (requireDefectLedger + requireRealGpuEvents ON!)
  const acceptance = evaluateAcceptanceFromRun(runDir, {
    expectedRunId: runId,
    expectedSourceHash: sourceHash,
    requireDefectLedger: true,
    requireRealGpuEvents: true,
  });
  fs.writeFileSync(path.join(runDir, "R18", "acceptance.json"), JSON.stringify(acceptance, null, 2), "utf8");
  return acceptance;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argVal = (prefix) => process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) || null;
  const runId = argVal("--run-id=") || process.env.V43_1_RUN_ID;
  const runDir =
    argVal("--run-dir=") ||
    (runId ? path.join(process.cwd(), "docs", "qa", "v43_1", runId) : null);
  const qaBuildLogPath = argVal("--build-log=") || null;
  if (!runId || !runDir) {
    console.error("Usage: node scripts/qa/v43_1-r18-finalize.mjs --run-id=<RUN_ID> [--run-dir=<PATH>] [--build-log=<LOG>]");
    process.exit(2);
  }
  finalizeRunEvidence({ appRoot: process.cwd(), runId, runDir, qaBuildLogPath })
    .then((acc) => {
      console.log("[R18] ACCEPTANCE RESULT:", JSON.stringify(acc, null, 2));
    })
    .catch((err) => {
      console.error("[R18] FATAL:", err);
      process.exit(1);
    });
}
