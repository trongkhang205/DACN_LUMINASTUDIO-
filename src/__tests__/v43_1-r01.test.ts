import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { evaluateAcceptanceFromRun } from "../../scripts/qa/v43-acceptance.mjs";

const temps: string[] = [];

function createCleanRunDir(sourceHash = "sha256-clean-source-hash") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "v43_1-r01-"));
  temps.push(dir);

  const tscLog = path.join(dir, "tsc.log");
  fs.writeFileSync(tscLog, "0 errors\n");

  fs.writeFileSync(
    path.join(dir, "manifest.json"),
    JSON.stringify({
      runId: "20261225_123000_a431b001e9",
      package: "R18",
      utc: "2026-12-25T12:35:00Z",
      head: "7a42f192035e5b4218bea35675126e08dff6946a",
      sourceHash,
      requestedProvider: "local_sdxl",
      effectiveProvider: "local_sdxl",
    })
  );
  fs.writeFileSync(
    path.join(dir, "events.ndjson"),
    JSON.stringify({ traceId: "tr-1", elapsedMs: 120, status: "OK", provider: "local_sdxl", fallback: false }) + "\n"
  );
  fs.writeFileSync(path.join(dir, "findings.md"), "# Findings\n0 open P0/P1.\n");
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify({ openP0: 0, openP1: 0 }));
  fs.writeFileSync(path.join(dir, "demo-snapshot-before.json"), JSON.stringify({ combinedDigest: "abc123" }));
  fs.writeFileSync(path.join(dir, "demo-snapshot-after.json"), JSON.stringify({ combinedDigest: "abc123" }));
  fs.writeFileSync(
    path.join(dir, "gpu-spans.json"),
    JSON.stringify([
      { id: "g1", startMs: 0, endMs: 10000, waitMs: 0 },
      { id: "g2", startMs: 10100, endMs: 20000, waitMs: 100 },
    ])
  );
  fs.writeFileSync(
    path.join(dir, "gates.json"),
    JSON.stringify({
      gates: [
        { name: "tsc", exitCode: 0, logPath: tscLog },
        { name: "vitest", exitCode: 0, passed: 443, failed: 0, testsRun: 443 },
        { name: "py_compile", exitCode: 0 },
        { name: "py_unittest", exitCode: 0, passed: 18, failed: 0, testsRun: 18 },
        { name: "next_build", exitCode: 0 },
      ],
    })
  );
  fs.writeFileSync(
    path.join(dir, "ai-eval.json"),
    JSON.stringify({
      status: "PASS",
      realAiEvaluated: true,
      isMock: false,
      claimType: "real",
      scores: [{ name: "identity", value: 0.92, denominator: 50 }],
    })
  );

  return { dir, sourceHash };
}

afterEach(() => {
  while (temps.length > 0) {
    fs.rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

describe("V43.1 R01 — Evidence-Driven Acceptance Evaluator (12 Mandatory Negative Cases + Positive GO)", () => {
  it("returns GO ONLY when every physical artifact, gate, hash, GPU span, and real AI eval passes", () => {
    const { dir, sourceHash } = createCleanRunDir();
    const res = evaluateAcceptanceFromRun(dir, {
      expectedRunId: "20261225_123000_a431b001e9",
      expectedSourceHash: sourceHash,
    });
    expect(res.decision).toBe("GO");
    expect(res.violations).toEqual([]);
  });

  it("1. rejects missing referenced log file", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.unlinkSync(path.join(dir, "tsc.log"));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("MISSING_LOG");
  });

  it("2. rejects missing required artifact (demo-snapshot-after.json)", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.unlinkSync(path.join(dir, "demo-snapshot-after.json"));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("MISSING_ARTIFACT");
  });

  it("3. rejects gate running 0 tests", () => {
    const { dir, sourceHash } = createCleanRunDir();
    const g = JSON.parse(fs.readFileSync(path.join(dir, "gates.json"), "utf8"));
    g.gates[1] = { name: "vitest", exitCode: 0, passed: 0, failed: 0, testsRun: 0 };
    fs.writeFileSync(path.join(dir, "gates.json"), JSON.stringify(g));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("ZERO_TESTS_COLLECTED");
  });

  it("4. rejects gate with non-zero exit code", () => {
    const { dir, sourceHash } = createCleanRunDir();
    const g = JSON.parse(fs.readFileSync(path.join(dir, "gates.json"), "utf8"));
    g.gates[4] = { name: "next_build", exitCode: 1 };
    fs.writeFileSync(path.join(dir, "gates.json"), JSON.stringify(g));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("NON_ZERO_EXIT");
  });

  it("5. rejects overlapping GPU spans", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.writeFileSync(
      path.join(dir, "gpu-spans.json"),
      JSON.stringify([
        { id: "g1", startMs: 0, endMs: 10000, waitMs: 0 },
        { id: "g2", startMs: 5000, endMs: 15000, waitMs: 0 },
      ])
    );
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("GPU_OVERLAP");
  });

  it("6. rejects open P0 defect", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify({ openP0: 1, openP1: 0 }));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("OPEN_P0_DEFECT");
  });

  it("7. rejects open P1 defect", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify({ openP0: 0, openP1: 2 }));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("OPEN_P1_DEFECT");
  });

  it("8. rejects artifacts belonging to a stale sourceHash", () => {
    const { dir } = createCleanRunDir("old-hash-111");
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: "new-hash-222" });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("SOURCE_HASH_MISMATCH");
  });

  it("9. rejects mock labeled as real AI evidence", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.writeFileSync(
      path.join(dir, "ai-eval.json"),
      JSON.stringify({ status: "PASS", realAiEvaluated: true, isMock: true, claimType: "real" })
    );
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("MOCK_LABELED_AS_REAL");
  });

  it("10. returns NOT_RUN & NO-GO when real AI evaluation has not been executed", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.writeFileSync(path.join(dir, "ai-eval.json"), JSON.stringify({ status: "NOT_RUN", realAiEvaluated: false }));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.matrix.find((m) => m.criterion === "REAL_AI_PRODUCT_EVALUATION")?.status).toBe("NOT_RUN");
  });

  it("11. rejects AI score missing denominator", () => {
    const { dir, sourceHash } = createCleanRunDir();
    fs.writeFileSync(
      path.join(dir, "ai-eval.json"),
      JSON.stringify({ status: "PASS", realAiEvaluated: true, scores: [{ name: "cer", value: 0.03 }] })
    );
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("SCORE_MISSING_DENOMINATOR");
  });

  it("12. rejects undeclared fallback when effectiveProvider differs from requestedProvider", () => {
    const { dir, sourceHash } = createCleanRunDir();
    const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    m.effectiveProvider = "cloud_nmt_secret_fallback";
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(m));
    const res = evaluateAcceptanceFromRun(dir, { expectedSourceHash: sourceHash });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.map((v) => v.code)).toContain("UNDECLARED_FALLBACK");
  });
});
