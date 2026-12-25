/**
 * V43 / V43.1 R01 — Evidence-Driven End-to-End Acceptance Evaluator (ZERO Hardcoded Constants)
 * - runAcceptance(context): evaluates structured boolean/tri-state acceptance flags.
 * - evaluateAcceptanceFromRun(runDir, opts): reads REAL files from disk (manifest.json, gates.json,
 *   events.ndjson, demo-snapshot-before.json, demo-snapshot-after.json, gpu-spans.json / gpu.jsonl,
 *   findings.json, ai-eval.json) and enforces all 12 negative integrity guards before allowing GO.
 */
import fs from "node:fs";
import path from "node:path";
import { validateRun } from "./v43-validate.mjs";
import { checkIntervals, parseGpuGateJsonl } from "./v43-load.mjs";
import { parseGpuTelemetryJsonl } from "./v43-gpu-telemetry.mjs";

/**
 * Computes P0/P1/P2 counts strictly from a verifiable defect ledger (ZERO hardcoded zeros).
 * Any CLOSED P0/P1 without both `reproTest` and `fixEvidence` is still treated as OPEN/UNVERIFIED.
 */
export function summarizeDefectLedger(ledger) {
  if (!ledger || !Array.isArray(ledger.defects)) {
    return {
      ok: false,
      status: "BLOCKED",
      reason: "Missing or invalid defect ledger (defects[] array required)",
      openP0: -1,
      openP1: -1,
      openP2: -1,
      unverifiedClosed: [],
    };
  }
  let openP0 = 0;
  let openP1 = 0;
  let openP2 = 0;
  const unverifiedClosed = [];

  for (const d of ledger.defects) {
    const id = String(d?.id || "").trim();
    const sev = String(d?.severity || "").toUpperCase();
    const st = String(d?.status || "OPEN").toUpperCase();
    if (!id || !["P0", "P1", "P2", "P3"].includes(sev)) {
      return {
        ok: false,
        status: "BLOCKED",
        reason: `Malformed defect entry in ledger: ${JSON.stringify(d)}`,
        openP0: -1,
        openP1: -1,
        openP2: -1,
        unverifiedClosed,
      };
    }
    const isClosed = st === "CLOSED" || st === "FIXED_VERIFIED";
    const hasProof = Boolean(String(d?.reproTest || "").trim()) && Boolean(String(d?.fixEvidence || "").trim());
    if (isClosed && (sev === "P0" || sev === "P1") && !hasProof) {
      unverifiedClosed.push(id);
      if (sev === "P0") openP0++;
      if (sev === "P1") openP1++;
      continue;
    }
    if (!isClosed) {
      if (sev === "P0") openP0++;
      else if (sev === "P1") openP1++;
      else if (sev === "P2") openP2++;
    }
  }
  return {
    ok: true,
    status: "OK",
    openP0,
    openP1,
    openP2,
    total: ledger.defects.length,
    unverifiedClosed,
  };
}

export function runAcceptance(context) {
  const ctx = context ?? {};
  const matrix = [];

  const evalBool = (criterion, val, passMsg, failMsg, mandatory = true) => {
    if (val === "NOT_RUN" || val === undefined || val === null) {
      matrix.push({ criterion, status: "NOT_RUN", mandatory, detail: failMsg });
    } else if (val === "BLOCKED") {
      matrix.push({ criterion, status: "BLOCKED", mandatory, detail: failMsg });
    } else if (val === true) {
      matrix.push({ criterion, status: "PASS", mandatory, detail: passMsg });
    } else {
      matrix.push({ criterion, status: "FAIL", mandatory, detail: failMsg });
    }
  };

  evalBool("G00_ISOLATED_QA_AND_DEMOS_INTACT", ctx.demosIntact, "Source demos SHA-256 unchanged", "Protected demo mismatch or not verified");
  evalBool("TECHNICAL_GATES_TSC_VITEST_PY_BUILD_E2E", ctx.technicalGatesAllPass, "tsc, vitest, python, lint, build, e2e all exit 0", "One or more technical gates failed");
  evalBool("ZERO_OPEN_P0_P1_CODE_DEFECTS", ctx.openP0P1CodeCount === 0, "0 open P0/P1 code defects", `${ctx.openP0P1CodeCount} P0/P1 code defects remain open`);
  evalBool("GPU_SINGLE_FLIGHT_AND_CLEAN_EXIT", ctx.gpuCleanAndSingleFlight, "maxActive <= 1, 0 OOM, QA GPU cleaned", "GPU overlap or uncleaned QA GPU process");
  evalBool("REAL_HUMAN_EVAL_60MIN_AUDIO_30P_MANGA_50S_STUDIO", ctx.humanAndFullGpuSoakComplete, "Full 60-min audio + 30p real OCR + 50-scene real GPU + 4-lang human 1-5 grading completed", "Pending real human evaluation / full 50-scene GPU & 60-min audio soak");

  const blockingReasons = matrix
    .filter((m) => m.mandatory && m.status !== "PASS")
    .map((m) => `${m.criterion}:${m.status}`);

  const decision = blockingReasons.length === 0 ? "GO" : "NO-GO";
  const reopenPackages = [];
  if (ctx.humanAndFullGpuSoakComplete !== true) {
    reopenPackages.push("G03(human-1-5)", "G04(real-30p-ocr)", "G05(real-60m-audio)", "G06/G15(real-50-scene-gpu)");
  }

  return {
    decision,
    blockingReasons,
    reopenPackages,
    matrix,
  };
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return { ok: false, error: `Missing file: ${path.basename(filePath)}` };
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(filePath, "utf8")) };
  } catch (err) {
    return { ok: false, error: `Invalid JSON in ${path.basename(filePath)}: ${err.message}` };
  }
}

/**
 * Evaluates release readiness strictly from physical artifacts in `runDir`.
 * Refuses GO on ANY of the 12 mandatory V43.1 R01 negative conditions:
 * 1. Missing log, 2. Missing artifact, 3. 0 tests executed, 4. Non-zero exit code,
 * 5. GPU overlap, 6. Open P0, 7. Open P1, 8. Source hash mismatch,
 * 9. Mock labeled as real, 10. Real AI evaluation missing/NOT_RUN,
 * 11. Score missing denominator, 12. Undeclared fallback.
 */
export function evaluateAcceptanceFromRun(runDir, opts = {}) {
  const expectedRunId = opts.expectedRunId ?? null;
  const expectedSourceHash = opts.expectedSourceHash ?? null;
  const violations = [];
  const matrix = [];

  if (!runDir || !fs.existsSync(runDir)) {
    return {
      decision: "NO-GO",
      violations: [{ code: "MISSING_ARTIFACT", message: `Run directory not found: ${runDir}` }],
      matrix: [{ criterion: "ARTIFACT_INTEGRITY", status: "FAIL", detail: "Missing run directory" }],
    };
  }

  // 1. Structural & manifest/events/gates validation via validateRun (catches missing files, 0 tests,
  //    exit != 0, mock labeled as real, missing denominator, undeclared fallback, secret leaks)
  const valErrors = validateRun(runDir);
  for (const e of valErrors) {
    violations.push(e);
  }

  const manifestRes = readJsonSafe(path.join(runDir, "manifest.json"));
  const gatesRes = readJsonSafe(path.join(runDir, "gates.json"));
  const findingsRes = readJsonSafe(path.join(runDir, "findings.json"));
  const beforeRes = readJsonSafe(path.join(runDir, "demo-snapshot-before.json"));
  const afterRes = readJsonSafe(path.join(runDir, "demo-snapshot-after.json"));
  const aiEvalRes = readJsonSafe(path.join(runDir, "ai-eval.json"));

  // Check runId & sourceHash match (Negative test #8)
  if (manifestRes.ok) {
    const m = manifestRes.data;
    if (expectedRunId && m.runId !== expectedRunId) {
      violations.push({ code: "RUN_ID_MISMATCH", message: `manifest.runId=${m.runId} !== ${expectedRunId}` });
    }
    const recordedHash = m.sourceHash ?? m.scopedSha256 ?? null;
    if (expectedSourceHash && recordedHash !== expectedSourceHash) {
      violations.push({
        code: "SOURCE_HASH_MISMATCH",
        message: `manifest sourceHash (${recordedHash}) !== expected (${expectedSourceHash})`,
      });
    }
    if (
      m.requestedProvider &&
      m.effectiveProvider &&
      m.effectiveProvider !== m.requestedProvider &&
      m.fallbackDeclared !== true
    ) {
      violations.push({
        code: "UNDECLARED_FALLBACK",
        message: `effectiveProvider (${m.effectiveProvider}) differs from requestedProvider (${m.requestedProvider}) without fallbackDeclared=true`,
      });
    }
  } else {
    violations.push({ code: "MISSING_ARTIFACT", message: manifestRes.error });
  }

  // Check technical gates & physical gate log files (Negative tests #1, #3, #4)
  let technicalPass = false;
  if (gatesRes.ok) {
    const gList = Array.isArray(gatesRes.data.gates) ? gatesRes.data.gates : [];
    const requiredGateNames = opts.requiredGateNames ?? ["tsc", "vitest", "py_compile", "py_unittest", "next_build"];
    const foundNames = new Set(gList.map((g) => g.name));
    for (const reqName of requiredGateNames) {
      if (!foundNames.has(reqName)) {
        violations.push({ code: "MISSING_GATE", message: `Required gate "${reqName}" absent from gates.json` });
      }
    }
    for (const g of gList) {
      if (g.logPath && !fs.existsSync(g.logPath)) {
        violations.push({ code: "MISSING_LOG", message: `Referenced log missing on disk: ${g.logPath}` });
      }
      if (g.exitCode !== 0) {
        violations.push({ code: "NON_ZERO_EXIT", message: `Gate "${g.name}" exited ${g.exitCode}` });
      }
      if (typeof g.testsRun === "number" && g.testsRun <= 0) {
        violations.push({ code: "ZERO_TESTS_COLLECTED", message: `Gate "${g.name}" ran 0 tests` });
      }
    }
    technicalPass = !violations.some((v) =>
      ["MISSING_GATE", "MISSING_LOG", "NON_ZERO_EXIT", "ZERO_TESTS_COLLECTED", "ZERO_GATES", "GATE_FAILED"].includes(v.code)
    );
  } else {
    violations.push({ code: "MISSING_ARTIFACT", message: gatesRes.error });
  }
  matrix.push({
    criterion: "TECHNICAL_GATES",
    status: technicalPass ? "PASS" : "FAIL",
    detail: technicalPass ? "All required gates passed with valid logs & non-zero test counts" : "Gate failure or missing log/tests",
  });

  // Check demo snapshots before === after (Data protection — NEVER allow copied before=after!)
  let demosPass = false;
  if (beforeRes.ok && afterRes.ok) {
    const bData = beforeRes.data;
    const aData = afterRes.data;
    if (bData.copiedFromAfter === true) {
      violations.push({ code: "INVALID_BEFORE_SNAPSHOT", message: "demo-snapshot-before.json was copied from after snapshot" });
    }
    const beforeIds = new Set((bData.demos || []).map((d) => String(d.id).toLowerCase()));
    const afterIds = new Set((aData.demos || []).map((d) => String(d.id).toLowerCase()));
    const missingAfterRun = [...beforeIds].filter((id) => !afterIds.has(id));
    if (missingAfterRun.length > 0) {
      violations.push({
        code: "DEMO_LOST_AFTER_RUN",
        message: `Demo(s) present before run disappeared after run: ${missingAfterRun.join(", ")}`,
      });
    }
    const digestMatch = Boolean(bData.combinedDigest) && bData.combinedDigest === aData.combinedDigest;
    if (!digestMatch) {
      violations.push({ code: "DEMO_CHECKSUM_DRIFT", message: "Protected demo checksum changed between before and after" });
    }
    demosPass = digestMatch && missingAfterRun.length === 0 && bData.copiedFromAfter !== true;
  } else {
    violations.push({ code: "MISSING_ARTIFACT", message: "Missing demo-snapshot-before.json or demo-snapshot-after.json" });
  }
  matrix.push({
    criterion: "PROTECTED_DEMOS_INTEGRITY",
    status: demosPass ? "PASS" : "FAIL",
    detail: demosPass ? "Independent before/after demo SHA-256 identical" : "Missing, copied, or drifted demo checksum",
  });

  // Check Open P0 / P1 defects strictly from verifiable defect ledger / findings.json (Negative tests #6, #7)
  let defectsStatus = "FAIL";
  const defectsLedgerRes = readJsonSafe(path.join(runDir, "defects.json"));
  if (defectsLedgerRes.ok) {
    const summ = summarizeDefectLedger(defectsLedgerRes.data);
    if (!summ.ok) {
      defectsStatus = "BLOCKED";
      violations.push({ code: "INVALID_DEFECT_LEDGER", message: summ.reason });
    } else {
      if (summ.unverifiedClosed.length > 0) {
        violations.push({
          code: "UNVERIFIED_CLOSED_DEFECT",
          message: `Closed P0/P1 without reproTest+fixEvidence: ${summ.unverifiedClosed.join(", ")}`,
        });
      }
      if (summ.openP0 > 0) violations.push({ code: "OPEN_P0_DEFECT", message: `${summ.openP0} open P0 defect(s)` });
      if (summ.openP1 > 0) violations.push({ code: "OPEN_P1_DEFECT", message: `${summ.openP1} open P1 defect(s)` });
      defectsStatus = summ.openP0 === 0 && summ.openP1 === 0 && summ.unverifiedClosed.length === 0 ? "PASS" : "FAIL";
    }
  } else if (findingsRes.ok && findingsRes.data.ledgerStatus === "BLOCKED") {
    defectsStatus = "BLOCKED";
    violations.push({ code: "MISSING_DEFECT_LEDGER", message: findingsRes.data.reason || "Defect ledger missing or unverifiable" });
  } else if (findingsRes.ok && !opts.requireDefectLedger) {
    const openP0 = Number(findingsRes.data.openP0 ?? -1);
    const openP1 = Number(findingsRes.data.openP1 ?? -1);
    if (openP0 > 0) violations.push({ code: "OPEN_P0_DEFECT", message: `${openP0} open P0 defect(s)` });
    if (openP1 > 0) violations.push({ code: "OPEN_P1_DEFECT", message: `${openP1} open P1 defect(s)` });
    if (openP0 < 0 || openP1 < 0) {
      violations.push({ code: "INVALID_FINDINGS_SCHEMA", message: "findings.json must explicitly declare numeric openP0 and openP1" });
    }
    defectsStatus = openP0 === 0 && openP1 === 0 ? "PASS" : "FAIL";
  } else {
    defectsStatus = "BLOCKED";
    violations.push({ code: "MISSING_DEFECT_LEDGER", message: "Missing defects.json / findings.json" });
  }
  matrix.push({
    criterion: "ZERO_OPEN_P0_P1",
    status: defectsStatus,
    detail: defectsStatus === "PASS" ? "0 open P0, 0 open P1 verified from defect ledger" : `Defect check status: ${defectsStatus}`,
  });

  // Check GPU single-flight telemetry from real enter/exit/error/oom log (Negative test #5)
  let gpuStatus = "FAIL";
  const gpuEventsPath = path.join(runDir, "gpu-events.jsonl");
  const gpuJsonPath = path.join(runDir, "gpu-spans.json");
  const gpuJsonlPath = path.join(runDir, "gpu.jsonl");
  if (fs.existsSync(gpuEventsPath)) {
    const parsed = parseGpuTelemetryJsonl(fs.readFileSync(gpuEventsPath, "utf8"), expectedRunId);
    for (const v of parsed.violations) violations.push(v);
    gpuStatus = parsed.ok ? "PASS" : "FAIL";
  } else if (!opts.requireRealGpuEvents && (fs.existsSync(gpuJsonPath) || fs.existsSync(gpuJsonlPath))) {
    const spans = fs.existsSync(gpuJsonPath)
      ? JSON.parse(fs.readFileSync(gpuJsonPath, "utf8"))
      : parseGpuGateJsonl(fs.readFileSync(gpuJsonlPath, "utf8"));
    const stats = checkIntervals(spans);
    if (stats.overlaps.length > 0 || stats.maxActive > 1) {
      violations.push({
        code: "GPU_OVERLAP",
        message: `GPU overlap detected: maxActive=${stats.maxActive}, overlaps=${stats.overlaps.length}`,
      });
    } else {
      gpuStatus = "PASS";
    }
  } else {
    gpuStatus = "NOT_RUN";
    violations.push({ code: "MISSING_GPU_TELEMETRY", message: "Missing real GPU telemetry (gpu-events.jsonl)" });
  }
  matrix.push({
    criterion: "GPU_SINGLE_FLIGHT",
    status: gpuStatus,
    detail: gpuStatus === "PASS" ? "maxActive <= 1, 0 overlaps, 0 OOM verified from telemetry" : `GPU telemetry status: ${gpuStatus}`,
  });

  // Check Real AI Evaluation & required product artifacts (Negative tests #9, #10, #11)
  let aiStatus = "NOT_RUN";
  if (aiEvalRes.ok) {
    const ai = aiEvalRes.data;
    const missingProducts = Array.isArray(ai.productArtifacts)
      ? ai.productArtifacts.filter((rel) => !fs.existsSync(path.isAbsolute(rel) ? rel : path.join(runDir, rel)))
      : [];
    if (ai.isMock === true && ai.claimType === "real") {
      violations.push({ code: "MOCK_LABELED_AS_REAL", message: "ai-eval.json labels mock results as real" });
      aiStatus = "FAIL";
    } else if (Array.isArray(ai.scores) && ai.scores.some((s) => typeof s.denominator !== "number" || s.denominator <= 0)) {
      violations.push({ code: "SCORE_MISSING_DENOMINATOR", message: "ai-eval.json contains score without valid denominator" });
      aiStatus = "FAIL";
    } else if (missingProducts.length > 0) {
      violations.push({
        code: "MISSING_PRODUCT_ARTIFACT",
        message: `Required product output missing on disk: ${missingProducts.join(", ")}`,
      });
      aiStatus = "FAIL";
    } else if (ai.status === "PASS" && ai.realAiEvaluated === true) {
      aiStatus = "PASS";
    } else if (ai.status === "BLOCKED") {
      aiStatus = "BLOCKED";
      violations.push({ code: "REAL_AI_EVAL_BLOCKED", message: ai.reason || "Real AI evaluation is blocked" });
    } else {
      aiStatus = "NOT_RUN";
      violations.push({ code: "REAL_AI_EVAL_NOT_RUN", message: ai.reason || "Real AI evaluation has not been completed" });
    }
  } else {
    aiStatus = "NOT_RUN";
    violations.push({ code: "REAL_AI_EVAL_NOT_RUN", message: "Missing ai-eval.json" });
  }
  matrix.push({
    criterion: "REAL_AI_PRODUCT_EVALUATION",
    status: aiStatus,
    detail: aiStatus === "PASS" ? "Real AI outputs evaluated with valid denominators" : `Real AI evaluation status: ${aiStatus}`,
  });

  const allPass = violations.length === 0 && matrix.every((m) => m.status === "PASS");

  return {
    decision: allPass ? "GO" : "NO-GO",
    violations,
    matrix,
  };
}
