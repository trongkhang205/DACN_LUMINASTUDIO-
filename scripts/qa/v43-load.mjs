/**
 * V43 G07 Resource Contention & GPU Single-Flight Interval Checker
 * - checkIntervals(gpuSpans) returns { overlaps, maxActive, waitMs, maxWaitMs, totalActiveMs }.
 * - Also parses gpu-*.jsonl telemetry produced by ai-service/gpu_gate.py into spans.
 */

export function parseGpuGateJsonl(jsonlText) {
  const active = new Map();
  const spans = [];
  const lines = String(jsonlText ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.event === "enter" && row.ticket) {
      active.set(row.ticket, row);
    } else if (row.event === "exit" && row.ticket && active.has(row.ticket)) {
      const start = active.get(row.ticket);
      active.delete(row.ticket);
      spans.push({
        id: row.ticket,
        kind: start.kind ?? "unknown",
        startMs: Number(start.at) / 1e6,
        endMs: Number(row.at) / 1e6,
        waitMs: Number(start.wait_ms ?? 0),
        memoryMiB: start.memory_mib ?? null,
      });
    }
  }
  return spans;
}

export function checkIntervals(gpuSpans) {
  if (!Array.isArray(gpuSpans)) {
    throw new Error("checkIntervals(gpuSpans) requires an array");
  }
  if (gpuSpans.length === 0) {
    return { overlaps: [], maxActive: 0, waitMs: 0, maxWaitMs: 0, totalActiveMs: 0 };
  }

  const normalized = gpuSpans.map((s, idx) => {
    const startMs = Number(s.startMs);
    const endMs = Number(s.endMs);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
      throw new Error(`Invalid GPU span interval at index ${idx}`);
    }
    return {
      id: String(s.id ?? `span_${idx}`),
      kind: String(s.kind ?? "unknown"),
      startMs,
      endMs,
      waitMs: Math.max(0, Number(s.waitMs ?? 0)),
    };
  });

  // Detect all pairwise strict overlaps (startA < endB && startB < endA)
  const overlaps = [];
  for (let i = 0; i < normalized.length; i++) {
    for (let j = i + 1; j < normalized.length; j++) {
      const a = normalized[i];
      const b = normalized[j];
      if (a.startMs < b.endMs && b.startMs < a.endMs) {
        overlaps.push({
          a: a.id,
          b: b.id,
          overlapMs: Math.round(Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs)),
        });
      }
    }
  }

  // Sweep line for exact maxActive (end events processed BEFORE start events at equal timestamps)
  const points = [];
  for (const s of normalized) {
    points.push({ t: s.startMs, delta: 1 });
    points.push({ t: s.endMs, delta: -1 });
  }
  points.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.delta - b.delta));

  let cur = 0;
  let maxActive = 0;
  for (const p of points) {
    cur += p.delta;
    if (cur > maxActive) maxActive = cur;
  }

  const waitMs = normalized.reduce((acc, s) => acc + s.waitMs, 0);
  const maxWaitMs = normalized.reduce((acc, s) => Math.max(acc, s.waitMs), 0);
  const totalActiveMs = Math.round(normalized.reduce((acc, s) => acc + (s.endMs - s.startMs), 0));

  return { overlaps, maxActive, waitMs, maxWaitMs, totalActiveMs };
}
