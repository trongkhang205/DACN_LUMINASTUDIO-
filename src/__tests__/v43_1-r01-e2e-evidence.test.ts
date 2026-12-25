import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { finalizeRunEvidence } from "../../scripts/qa/v43_1-r18-finalize.mjs";
import { appendGpuEvent } from "../../scripts/qa/v43-gpu-telemetry.mjs";

const tmpDirs: string[] = [];

function createValidBaseRun(runId = "20261225_143000_f431b002c8", sourceHash = "hash_valid_123456") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumina-r01-e2e-"));
  tmpDirs.push(dir);
  const logDir = path.join(dir, "logs");
  fs.mkdirSync(logDir, { recursive: true });

  const makeLog = (name: string) => {
    const lp = path.join(logDir, `${name}.log`);
    fs.writeFileSync(lp, `${name} passed\n`, "utf8");
    return lp;
  };

  fs.writeFileSync(
    path.join(dir, "gates.json"),
    JSON.stringify({
      runId,
      sourceHash,
      gates: [
        { name: "tsc", exitCode: 0, logPath: makeLog("tsc") },
        { name: "vitest", exitCode: 0, testsRun: 461, logPath: makeLog("vitest") },
        { name: "py_compile", exitCode: 0, logPath: makeLog("py_compile") },
        { name: "py_unittest", exitCode: 0, testsRun: 18, logPath: makeLog("py_unittest") },
        { name: "next_build", exitCode: 0, logPath: makeLog("next_build") },
      ],
    }),
    "utf8"
  );

  fs.writeFileSync(
    path.join(dir, "events.ndjson"),
    JSON.stringify({ runId, stage: "R15", status: "OK" }) + "\n",
    "utf8"
  );

  const demoSnap = {
    combinedDigest: "c36f039f52418e5a5486fec0e7a514da374c0229211e7cb95b42815cba84b604",
    demoCount: 3,
    demos: [
      { id: "348ce9d3-e705-4555-ae68-16de7b09b625" },
      { id: "77913623-5454-4f11-a7e6-a581d3ba68a6" },
      { id: "069c6237-49fe-4ffc-9f78-62f8489b195e" },
    ],
  };
  fs.writeFileSync(path.join(dir, "demo-snapshot-before.json"), JSON.stringify(demoSnap), "utf8");
  fs.writeFileSync(path.join(dir, "demo-snapshot-after.json"), JSON.stringify(demoSnap), "utf8");

  fs.writeFileSync(
    path.join(dir, "defects.json"),
    JSON.stringify({
      schemaVersion: 1,
      defects: [
        {
          id: "DEF-001",
          severity: "P1",
          status: "CLOSED",
          summary: "Stale renderer.warm caused 500 on Manga OCR",
          reproTest: "v43_1-r08-manga-real.mjs",
          fixEvidence: "ai-service/gpu_gate.py + R08 5/5 exit 0",
        },
      ],
    }),
    "utf8"
  );

  const gpuLog = path.join(dir, "gpu-events.jsonl");
  appendGpuEvent(gpuLog, { runId, jobId: "job1", kind: "ollama", pid: 1001, event: "enter", tsMs: 1000, skipSmi: true });
  appendGpuEvent(gpuLog, { runId, jobId: "job1", kind: "ollama", pid: 1001, event: "exit", tsMs: 5000, skipSmi: true });
  appendGpuEvent(gpuLog, { runId, jobId: "job2", kind: "renderer", pid: 1002, event: "enter", tsMs: 6000, skipSmi: true });
  appendGpuEvent(gpuLog, { runId, jobId: "job2", kind: "renderer", pid: 1002, event: "exit", tsMs: 18000, skipSmi: true });

  fs.writeFileSync(path.join(dir, "product-comic.html"), "<html>ok</html>", "utf8");
  fs.writeFileSync(
    path.join(dir, "ai-eval.json"),
    JSON.stringify({
      runId,
      sourceHash,
      isMock: false,
      claimType: "real",
      realAiEvaluated: true,
      status: "PASS",
      productArtifacts: ["product-comic.html"],
      scores: [{ metric: "headcount", numerator: 49, denominator: 50 }],
    }),
    "utf8"
  );

  return { dir, runId, sourceHash };
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("V43.1 R01/R18 Full Pipeline (finalizeRunEvidence -> evaluateAcceptanceFromRun)", () => {
  it("returns GO on a complete, valid, verified fixture (proves evaluator is not hardcoded NO-GO)", async () => {
    const { dir, runId, sourceHash } = createValidBaseRun();
    const res = await finalizeRunEvidence({
      runId,
      runDir: dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: sourceHash,
      gitHead: "7a42f19",
    });
    expect(res.decision).toBe("GO");
    expect(res.violations).toEqual([]);
  });

  it("blocks GO when demo-snapshot-before.json is missing (NEVER copies after -> before)", async () => {
    const { dir, runId, sourceHash } = createValidBaseRun();
    fs.unlinkSync(path.join(dir, "demo-snapshot-before.json"));
    const res = await finalizeRunEvidence({
      runId,
      runDir: dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: sourceHash,
      gitHead: "7a42f19",
    });
    expect(res.decision).toBe("NO-GO");
    expect(fs.existsSync(path.join(dir, "demo-snapshot-before.json"))).toBe(false);
    expect(res.violations.some((v) => v.code === "MISSING_ARTIFACT" && v.message.includes("demo-snapshot-before.json"))).toBe(true);
  });

  it("blocks GO when a protected demo disappears after run", async () => {
    const { dir, runId, sourceHash } = createValidBaseRun();
    fs.writeFileSync(
      path.join(dir, "demo-snapshot-after.json"),
      JSON.stringify({
        combinedDigest: "changed_digest",
        demoCount: 2,
        demos: [{ id: "348ce9d3-e705-4555-ae68-16de7b09b625" }, { id: "77913623-5454-4f11-a7e6-a581d3ba68a6" }],
      }),
      "utf8"
    );
    const res = await finalizeRunEvidence({
      runId,
      runDir: dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: sourceHash,
      gitHead: "7a42f19",
    });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.some((v) => v.code === "DEMO_LOST_AFTER_RUN")).toBe(true);
  });

  it("blocks GO when gpu-events.jsonl is missing (NEVER infers 0 overlap)", async () => {
    const { dir, runId, sourceHash } = createValidBaseRun();
    fs.unlinkSync(path.join(dir, "gpu-events.jsonl"));
    const res = await finalizeRunEvidence({
      runId,
      runDir: dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: sourceHash,
      gitHead: "7a42f19",
    });
    expect(res.decision).toBe("NO-GO");
    expect(res.violations.some((v) => v.code === "MISSING_GPU_TELEMETRY")).toBe(true);
  });

  it("detects real GPU overlap, unclosed enter, and OOM in gpu-events.jsonl fixture", async () => {
    const { dir, runId, sourceHash } = createValidBaseRun();
    const gpuLog = path.join(dir, "gpu-events.jsonl");
    fs.writeFileSync(gpuLog, "", "utf8");
    appendGpuEvent(gpuLog, { runId, jobId: "a", kind: "ollama", pid: 1, event: "enter", tsMs: 1000, skipSmi: true });
    appendGpuEvent(gpuLog, { runId, jobId: "b", kind: "renderer", pid: 2, event: "enter", tsMs: 2000, skipSmi: true });
    appendGpuEvent(gpuLog, { runId, jobId: "a", kind: "ollama", pid: 1, event: "exit", tsMs: 4000, skipSmi: true });
    appendGpuEvent(gpuLog, { runId, jobId: "b", kind: "renderer", pid: 2, event: "exit", tsMs: 5000, skipSmi: true });
    appendGpuEvent(gpuLog, { runId, jobId: "c", kind: "renderer", pid: 2, event: "enter", tsMs: 6000, skipSmi: true });
    appendGpuEvent(gpuLog, { runId, jobId: "c", kind: "renderer", pid: 2, event: "oom", tsMs: 6500, error: "CUDA OOM", skipSmi: true });

    const res = await finalizeRunEvidence({
      runId,
      runDir: dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: sourceHash,
      gitHead: "7a42f19",
    });
    expect(res.decision).toBe("NO-GO");
    const codes = res.violations.map((v) => v.code);
    expect(codes).toContain("GPU_OVERLAP");
    expect(codes).toContain("UNMATCHED_GPU_ENTER");
    expect(codes).toContain("GPU_OOM_EVENT");
  });

  it("blocks GO (BLOCKED) when defects.json is missing or has an unverified/open P1", async () => {
    const case1 = createValidBaseRun();
    fs.unlinkSync(path.join(case1.dir, "defects.json"));
    const res1 = await finalizeRunEvidence({
      runId: case1.runId,
      runDir: case1.dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: case1.sourceHash,
      gitHead: "7a42f19",
    });
    expect(res1.decision).toBe("NO-GO");
    expect(res1.matrix.find((m) => m.criterion === "ZERO_OPEN_P0_P1")?.status).toBe("BLOCKED");

    const case2 = createValidBaseRun();
    fs.writeFileSync(
      path.join(case2.dir, "defects.json"),
      JSON.stringify({
        schemaVersion: 1,
        defects: [{ id: "P1-FAKE-CLOSE", severity: "P1", status: "CLOSED", summary: "Closed without proof" }],
      }),
      "utf8"
    );
    const res2 = await finalizeRunEvidence({
      runId: case2.runId,
      runDir: case2.dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: case2.sourceHash,
      gitHead: "7a42f19",
    });
    expect(res2.decision).toBe("NO-GO");
    expect(res2.violations.some((v) => v.code === "UNVERIFIED_CLOSED_DEFECT")).toBe(true);
  });

  it("blocks GO on missing log, 0 tests, wrong hash, mock labeled real, and missing product output", async () => {
    // Missing product output
    const cProd = createValidBaseRun();
    fs.unlinkSync(path.join(cProd.dir, "product-comic.html"));
    const rProd = await finalizeRunEvidence({
      runId: cProd.runId,
      runDir: cProd.dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: cProd.sourceHash,
      gitHead: "7a42f19",
    });
    expect(rProd.decision).toBe("NO-GO");
    expect(rProd.violations.some((v) => v.code === "MISSING_PRODUCT_ARTIFACT")).toBe(true);

    // Mock labeled real + wrong hash + 0 tests
    const cBad = createValidBaseRun();
    fs.writeFileSync(
      path.join(cBad.dir, "ai-eval.json"),
      JSON.stringify({ isMock: true, claimType: "real", status: "PASS", realAiEvaluated: true }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cBad.dir, "manifest.json"),
      JSON.stringify({ runId: cBad.runId, package: "R18", utc: new Date().toISOString(), head: "7a42f19", sourceHash: "WRONG_HASH" }),
      "utf8"
    );
    const gatesObj = JSON.parse(fs.readFileSync(path.join(cBad.dir, "gates.json"), "utf8"));
    gatesObj.gates[1].testsRun = 0;
    fs.writeFileSync(path.join(cBad.dir, "gates.json"), JSON.stringify(gatesObj), "utf8");

    const rBad = await finalizeRunEvidence({
      runId: cBad.runId,
      runDir: cBad.dir,
      skipLiveGates: true,
      skipDbSnapshot: true,
      expectedSourceHash: cBad.sourceHash,
      gitHead: "7a42f19",
    });
    expect(rBad.decision).toBe("NO-GO");
    const codes = rBad.violations.map((v) => v.code);
    expect(codes).toContain("MOCK_LABELED_AS_REAL");
    expect(codes).toContain("SOURCE_HASH_MISMATCH");
    expect(codes).toContain("ZERO_TESTS_COLLECTED");
  });
});
