import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  summarize,
  detectSecretLeak,
  recomputeFromNdjson,
} from "../../scripts/qa/v43-metrics.mjs";
import { PROTECTED_DEMO_IDS } from "../../scripts/qa/v43-context.mjs";

describe("V43 G01 — summarize(events) & fixture manifest", () => {
  it("computes exact median=200, msPerAccepted=600, p95=null for [100, 200, 900] with 2 accepted", () => {
    const events = [
      { traceId: "t1", stage: "render", itemId: "s1", attempt: 1, elapsedMs: 100, status: "OK", accepted: true, provider: "local_sdxl" },
      { traceId: "t1", stage: "render", itemId: "s2", attempt: 1, elapsedMs: 200, status: "OK", accepted: true, provider: "local_sdxl" },
      { traceId: "t1", stage: "render", itemId: "s3", attempt: 2, elapsedMs: 900, status: "FAIL", accepted: false, errorCode: "BLUR_REJECT", provider: "local_sdxl" },
    ];
    const res = summarize(events);
    expect(res.count).toBe(3);
    expect(res.acceptedCount).toBe(2);
    expect(res.errorCount).toBe(1);
    expect(res.retryCount).toBe(1);
    expect(res.medianMs).toBe(200);
    expect(res.msPerAccepted).toBe(600);
    expect(res.p95Ms).toBeNull();
    expect(res.minMs).toBe(100);
    expect(res.maxMs).toBe(900);
    expect(res.status).toBe("OK");
  });

  it("computes p95 using ceil(0.95 * n) 1-based rank when n >= 20", () => {
    const events = Array.from({ length: 20 }, (_, i) => ({
      traceId: "t20",
      stage: "translate",
      itemId: `i${i + 1}`,
      attempt: 1,
      elapsedMs: (i + 1) * 10,
      status: "OK",
      accepted: true,
      provider: "local_ollama",
    }));
    const res = summarize(events);
    // ceil(0.95 * 20) = 19th item -> 190ms
    expect(res.p95Ms).toBe(190);
    expect(res.medianMs).toBe(105);
  });

  it("handles empty samples, all-error samples, retries, timeouts, and missing provider metadata honestly", () => {
    const empty = summarize([]);
    expect(empty.count).toBe(0);
    expect(empty.status).toBe("EMPTY");
    expect(empty.medianMs).toBeNull();
    expect(empty.msPerAccepted).toBeNull();

    const allFail = summarize([
      { traceId: "tf", stage: "ocr", itemId: "p1", attempt: 1, elapsedMs: 400, status: "TIMEOUT", errorCode: "HTTP_504", accepted: false },
      { traceId: "tf", stage: "ocr", itemId: "p1", attempt: 2, elapsedMs: 600, status: "FAIL", errorCode: "EMPTY_OCR", accepted: false, fallback: true },
    ]);
    expect(allFail.status).toBe("UNACCEPTABLE");
    expect(allFail.acceptedCount).toBe(0);
    expect(allFail.errorCount).toBe(2);
    expect(allFail.timeoutCount).toBe(1);
    expect(allFail.retryCount).toBe(1);
    expect(allFail.fallbackCount).toBe(1);
    expect(allFail.msPerAccepted).toBeNull();
    // Must NEVER invent a provider name when omitted
    expect(allFail.providers).toEqual([]);
    expect(allFail.missingProviderCount).toBe(2);
  });

  it("rejects invalid monotonic clock values (negative, NaN, Infinity)", () => {
    expect(() => summarize([{ elapsedMs: -5, status: "OK" }])).toThrow(/Invalid monotonic elapsedMs/i);
    expect(() => summarize([{ elapsedMs: Number.NaN, status: "OK" }])).toThrow(/Invalid monotonic elapsedMs/i);
    expect(() => summarize([{ elapsedMs: Number.POSITIVE_INFINITY, status: "OK" }])).toThrow(
      /Invalid monotonic elapsedMs/i
    );
  });

  it("rejects telemetry events containing fake/real secret leaks", () => {
    const fakes = [
      { elapsedMs: 50, status: "OK", errorCode: "AIzaSyFakeKey1234567890abcdef12345" },
      { elapsedMs: 50, status: "OK", errorCode: "gsk_FakeGroqKey1234567890abcdef1234" },
      { elapsedMs: 50, status: "OK", errorCode: "sk-xai-FakeSecretToken1234567890" },
      { elapsedMs: 50, status: "OK", itemId: "Bearer eyJhbGciOiJIUzI1NiJ9.fake.sig" },
      { elapsedMs: 50, status: "OK", itemId: "password=SuperSecretPassword123" },
      { elapsedMs: 50, status: "OK", itemId: "cookie=next-auth.session-token=abcdef1234567890" },
    ];
    for (const ev of fakes) {
      expect(detectSecretLeak(ev)).not.toBeNull();
      expect(() => summarize([ev])).toThrow(/Secret leak detected/i);
    }
  });

  it("recomputes identical summary from events.ndjson text", () => {
    const ndjson = [
      JSON.stringify({ traceId: "tr1", stage: "db", itemId: "a", attempt: 1, elapsedMs: 12, status: "OK", accepted: true, provider: "sqlserver_qa" }),
      JSON.stringify({ traceId: "tr1", stage: "render", itemId: "a", attempt: 1, elapsedMs: 38, status: "OK", accepted: true, provider: "chromium_qa" }),
    ].join("\n");
    const { events, summary } = recomputeFromNdjson(ndjson);
    expect(events).toHaveLength(2);
    expect(summary.totalMs).toBe(50);
    expect(summary.medianMs).toBe(25);
    expect(summary.msPerAccepted).toBe(25);
  });

  it("validates scripts/qa/v43-fixtures.json has authorized metadata, 20% holdout splits, and 0 protected demo IDs", () => {
    const raw = fs.readFileSync(path.resolve("scripts/qa/v43-fixtures.json"), "utf8");
    const manifest = JSON.parse(raw);
    expect(manifest.licensePolicy).toBe("synthetic-qa-internal-only");
    expect(manifest.canonicalScenario.chapters).toHaveLength(3);
    expect(manifest.canonicalScenario.characters).toHaveLength(5);
    expect(manifest.canonicalScenario.locations).toHaveLength(3);

    // Ensure no protected demo ID appears anywhere in fixtures
    for (const demoId of PROTECTED_DEMO_IDS) {
      expect(raw.toLowerCase()).not.toContain(demoId.toLowerCase());
    }

    // Verify holdout ratios on G03 (2/10), G04 (6/30), G06 (10/50)
    for (const pkg of ["G03", "G04", "G06"]) {
      const dev = manifest.suites.filter((s: { package: string; split: string }) => s.package === pkg && s.split === "dev");
      const holdout = manifest.suites.filter((s: { package: string; split: string }) => s.package === pkg && s.split === "holdout");
      const devCount = dev.reduce((a: number, s: { itemCount: number }) => a + s.itemCount, 0);
      const holdoutCount = holdout.reduce((a: number, s: { itemCount: number }) => a + s.itemCount, 0);
      expect(holdoutCount / (devCount + holdoutCount)).toBeCloseTo(0.2, 5);
    }
  });
});
