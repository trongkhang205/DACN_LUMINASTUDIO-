/**
 * V43.1 R01 — Real GPU Acquire/Release Telemetry Writer & Strict Span Validator
 * - Records real enter/exit/error/oom events with runId, jobId, kind, pid, monotonic/epoch tsMs, memUsedMiB, tempC.
 * - NEVER fabricates synthetic non-overlapping intervals.
 * - Detects overlaps, missing enter/exit pairs, GPU errors, OOM events, and runId mismatch.
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { checkIntervals } from "./v43-load.mjs";

export function sampleNvidiaSmi() {
  try {
    const out = execSync(
      "nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits",
      { encoding: "utf8", timeout: 3000 }
    ).trim();
    const [utilPct, memUsedMiB, memTotalMiB, tempC] = out.split(",").map((s) => Number(s.trim()));
    return { utilPct, memUsedMiB, memTotalMiB, tempC };
  } catch {
    return null;
  }
}

export function appendGpuEvent(jsonlPath, eventObj) {
  fs.mkdirSync(path.dirname(jsonlPath), { recursive: true });
  const smi = eventObj.skipSmi ? null : sampleNvidiaSmi();
  const row = {
    runId: String(eventObj.runId || ""),
    jobId: String(eventObj.jobId || ""),
    kind: String(eventObj.kind || "unknown"),
    pid: Number(eventObj.pid ?? process.pid),
    event: String(eventObj.event || ""),
    tsMs: Number(eventObj.tsMs ?? Date.now()),
    isoUtc: new Date(Number(eventObj.tsMs ?? Date.now())).toISOString(),
    memUsedMiB: eventObj.memUsedMiB ?? smi?.memUsedMiB ?? null,
    tempC: eventObj.tempC ?? smi?.tempC ?? null,
    ...(eventObj.error ? { error: String(eventObj.error) } : {}),
  };
  fs.appendFileSync(jsonlPath, JSON.stringify(row) + "\n", "utf8");
  return row;
}

export function parseGpuTelemetryJsonl(jsonlText, expectedRunId = null) {
  const lines = String(jsonlText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const violations = [];
  if (lines.length === 0) {
    violations.push({ code: "MISSING_GPU_TELEMETRY", message: "gpu-events.jsonl is empty (cannot infer 0 overlap)" });
    return { ok: false, spans: [], overlaps: [], maxActive: 0, oomCount: 0, errorCount: 0, violations };
  }

  const openJobs = new Map();
  const spans = [];
  let oomCount = 0;
  let errorCount = 0;

  for (let i = 0; i < lines.length; i++) {
    let row;
    try {
      row = JSON.parse(lines[i]);
    } catch {
      violations.push({ code: "CORRUPT_GPU_TELEMETRY", message: `Invalid JSON on gpu-events.jsonl line ${i + 1}` });
      continue;
    }

    if (expectedRunId && row.runId && row.runId !== expectedRunId) {
      violations.push({
        code: "GPU_RUN_ID_MISMATCH",
        message: `GPU event line ${i + 1} has runId=${row.runId}, expected ${expectedRunId}`,
      });
    }

    const jobId = String(row.jobId || "").trim();
    const tsMs = Number(row.tsMs);
    if (!jobId || !Number.isFinite(tsMs)) {
      violations.push({ code: "INVALID_GPU_EVENT", message: `GPU event line ${i + 1} missing jobId or numeric tsMs` });
      continue;
    }

    if (row.event === "enter") {
      if (openJobs.has(jobId)) {
        violations.push({ code: "DUPLICATE_GPU_ENTER", message: `Duplicate enter for jobId=${jobId}` });
      }
      openJobs.set(jobId, row);
    } else if (row.event === "exit") {
      const start = openJobs.get(jobId);
      if (!start) {
        violations.push({ code: "UNMATCHED_GPU_EXIT", message: `Exit without matching enter for jobId=${jobId}` });
      } else {
        openJobs.delete(jobId);
        if (tsMs < Number(start.tsMs)) {
          violations.push({ code: "NEGATIVE_GPU_SPAN", message: `Negative duration for jobId=${jobId}` });
        } else {
          spans.push({
            id: jobId,
            kind: start.kind || row.kind || "unknown",
            pid: start.pid,
            startMs: Number(start.tsMs),
            endMs: tsMs,
          });
        }
      }
    } else if (row.event === "oom") {
      oomCount++;
      violations.push({ code: "GPU_OOM_EVENT", message: `OOM recorded on jobId=${jobId}: ${row.error || "CUDA OOM"}` });
    } else if (row.event === "error") {
      errorCount++;
      violations.push({ code: "GPU_ERROR_EVENT", message: `GPU error recorded on jobId=${jobId}: ${row.error || "error"}` });
    }
  }

  for (const [jobId] of openJobs.entries()) {
    violations.push({ code: "UNMATCHED_GPU_ENTER", message: `Unclosed GPU enter without exit for jobId=${jobId}` });
  }

  let stats = { overlaps: [], maxActive: 0, waitMs: 0, maxWaitMs: 0, totalActiveMs: 0 };
  if (spans.length > 0) {
    stats = checkIntervals(spans);
    if (stats.overlaps.length > 0 || stats.maxActive > 1) {
      violations.push({
        code: "GPU_OVERLAP",
        message: `Real GPU overlap detected: maxActive=${stats.maxActive}, overlaps=${stats.overlaps.length}`,
      });
    }
  } else if (violations.length === 0) {
    violations.push({ code: "ZERO_GPU_SPANS", message: "No completed GPU spans found in gpu-events.jsonl" });
  }

  return {
    ok: violations.length === 0,
    spans,
    overlaps: stats.overlaps,
    maxActive: stats.maxActive,
    oomCount,
    errorCount,
    violations,
  };
}
