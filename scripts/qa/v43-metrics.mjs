/**
 * V43 G01 Telemetry Metrics & Sanitization Engine
 * - Deterministic summarization from raw event arrays or NDJSON logs.
 * - Rejects invalid monotonic clocks (< 0, NaN, Infinity) and secret leaks.
 * - Never auto-assigns a provider name when metadata is missing.
 */

const SECRET_PATTERNS = [
  { name: "google_api_key", re: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { name: "groq_api_key", re: /\bgsk_[0-9A-Za-z]{20,}\b/ },
  { name: "openai_or_xai_key", re: /\bsk-(?:proj-|xai-)?[0-9A-Za-z_-]{16,}\b/ },
  { name: "bearer_token", re: /\bBearer\s+[A-Za-z0-9._-]{16,}\b/i },
  { name: "db_password", re: /\b(?:password|pwd)\s*=\s*[^;\s"'`]{4,}/i },
  { name: "cookie_header", re: /\b(?:next-auth\.session-token|cookie)\s*[:=]\s*[^\s;]{8,}/i },
  { name: "internal_secret", re: /\bX-Internal-API-Key\s*[:=]\s*\S{6,}/i },
];

export function detectSecretLeak(value) {
  const serialized = typeof value === "string" ? value : JSON.stringify(value ?? "");
  for (const { name, re } of SECRET_PATTERNS) {
    if (re.test(serialized)) {
      return name;
    }
  }
  return null;
}

export function assertEventSafe(event) {
  if (!event || typeof event !== "object") {
    throw new Error("Telemetry event must be an object");
  }
  const leak = detectSecretLeak(event);
  if (leak) {
    throw new Error(`Secret leak detected in telemetry event (${leak})`);
  }
  const ms = event.elapsedMs;
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
    throw new Error(`Invalid monotonic elapsedMs: ${String(ms)}`);
  }
  return true;
}

export function normalizeEvent(event) {
  assertEventSafe(event);
  return {
    traceId: event.traceId ?? null,
    stage: event.stage ?? null,
    itemId: event.itemId ?? null,
    attempt: Number.isInteger(event.attempt) && event.attempt >= 1 ? event.attempt : 1,
    startedUtc: event.startedUtc ?? null,
    elapsedMs: event.elapsedMs,
    cache: event.cache ?? null,
    status: event.status ?? null,
    accepted:
      typeof event.accepted === "boolean"
        ? event.accepted
        : event.status === "OK",
    errorCode: event.errorCode ?? null,
    provider: typeof event.provider === "string" && event.provider.trim() ? event.provider.trim() : null,
    executionMode: event.executionMode ?? null, // "offline" | "local" | "cloud" | null
    fallback: Boolean(event.fallback),
    gpuPeakMiB: typeof event.gpuPeakMiB === "number" ? event.gpuPeakMiB : null,
    gpuTempC: typeof event.gpuTempC === "number" ? event.gpuTempC : null,
    ramFreeMiB: typeof event.ramFreeMiB === "number" ? event.ramFreeMiB : null,
    tokenCostUsd: typeof event.tokenCostUsd === "number" ? event.tokenCostUsd : null,
  };
}

/**
 * Summarizes telemetry events according to V43 statistical rules:
 * - medianMs: exact median of elapsedMs (null if n === 0)
 * - p95Ms: ceil(0.95 * n) 1-based rank ONLY when n >= 20, else null
 * - msPerAccepted: total elapsedMs across ALL attempts (including failed/retried/rejected)
 *   divided by acceptedCount; null when acceptedCount === 0 (status = "UNACCEPTABLE")
 * - Never auto-assigns a provider when event.provider is absent.
 */
export function summarize(events) {
  if (!Array.isArray(events)) {
    throw new Error("summarize(events) expects an array");
  }
  if (events.length === 0) {
    return {
      count: 0,
      errorCount: 0,
      acceptedCount: 0,
      retryCount: 0,
      timeoutCount: 0,
      fallbackCount: 0,
      missingProviderCount: 0,
      totalMs: 0,
      medianMs: null,
      p95Ms: null,
      minMs: null,
      maxMs: null,
      msPerAccepted: null,
      firstPassAcceptedCount: 0,
      firstPassRate: null,
      providers: [],
      executionModes: [],
      status: "EMPTY",
    };
  }

  const normalized = events.map(normalizeEvent);
  const times = normalized.map((e) => e.elapsedMs).sort((a, b) => a - b);
  const n = times.length;
  const totalMs = times.reduce((acc, v) => acc + v, 0);

  const mid = Math.floor(n / 2);
  const medianMs = n % 2 === 1 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  const p95Ms = n >= 20 ? times[Math.ceil(0.95 * n) - 1] : null;
  const minMs = times[0];
  const maxMs = times[n - 1];

  let errorCount = 0;
  let acceptedCount = 0;
  let retryCount = 0;
  let timeoutCount = 0;
  let fallbackCount = 0;
  let missingProviderCount = 0;
  let firstPassAcceptedCount = 0;
  const providersSet = new Set();
  const modesSet = new Set();

  for (const e of normalized) {
    const isTimeout = e.status === "TIMEOUT" || /timeout/i.test(String(e.errorCode ?? ""));
    const isError = isTimeout || e.status === "FAIL" || e.status === "ERROR";
    if (isTimeout) timeoutCount += 1;
    if (isError) errorCount += 1;
    if (e.accepted && !isError) {
      acceptedCount += 1;
      if (e.attempt === 1) firstPassAcceptedCount += 1;
    }
    if (e.attempt > 1) retryCount += 1;
    if (e.fallback) fallbackCount += 1;
    if (e.provider === null) {
      missingProviderCount += 1;
    } else {
      providersSet.add(e.provider);
    }
    if (e.executionMode) modesSet.add(e.executionMode);
  }

  const msPerAccepted = acceptedCount > 0 ? totalMs / acceptedCount : null;
  const firstPassRate = n > 0 ? firstPassAcceptedCount / n : null;
  const status = acceptedCount === 0 ? "UNACCEPTABLE" : "OK";

  return {
    count: n,
    errorCount,
    acceptedCount,
    retryCount,
    timeoutCount,
    fallbackCount,
    missingProviderCount,
    totalMs,
    medianMs,
    p95Ms,
    minMs,
    maxMs,
    msPerAccepted,
    firstPassAcceptedCount,
    firstPassRate,
    providers: [...providersSet].sort(),
    executionModes: [...modesSet].sort(),
    status,
  };
}

export function recomputeFromNdjson(ndjsonText) {
  const lines = String(ndjsonText ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const events = lines.map((line, idx) => {
    try {
      return JSON.parse(line);
    } catch (err) {
      throw new Error(`Invalid JSON at NDJSON line ${idx + 1}: ${err.message}`);
    }
  });
  return { events, summary: summarize(events) };
}
