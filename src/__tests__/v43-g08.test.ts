import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateRun } from "../../scripts/qa/v43-validate.mjs";

const temps: string[] = [];
function mkTemp(prefix = "v43-g08-") {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(d);
  return d;
}

afterEach(() => {
  while (temps.length > 0) {
    fs.rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

describe("V43 G08 — validateRun(dir) evidence integrity checks", () => {
  it("passes cleanly on our actual G00..G07 run directories", () => {
    const base = path.resolve("docs/qa/v43/20261225_112054_0b2133e58e");
    for (const pkg of ["G00", "G01", "G02", "G03", "G04", "G05", "G06", "G07"]) {
      const errs = validateRun(path.join(base, pkg));
      expect(errs, `Unexpected errors in ${pkg}: ${JSON.stringify(errs)}`).toEqual([]);
    }
  });

  it("rejects missing logs, 0 tests, mock labeled as real, missing denominator, undeclared fallback, and bad license", () => {
    const dir = mkTemp();
    fs.writeFileSync(
      path.join(dir, "manifest.json"),
      JSON.stringify({
        runId: "20261225_112054_0b2133e58e",
        package: "G99",
        utc: "2026-12-25T11:45:00Z",
        head: "abc123",
        license: "scraped-copyrighted-unauthorized",
        isMock: true,
        claimType: "real",
      })
    );
    fs.writeFileSync(
      path.join(dir, "gates.json"),
      JSON.stringify({
        gates: [{ name: "empty_suite", exitCode: 0, passed: 0, failed: 0 }],
        scores: [{ name: "identity", value: 0.95 }],
      })
    );
    fs.writeFileSync(
      path.join(dir, "events.ndjson"),
      JSON.stringify({ traceId: "t1", elapsedMs: 10, status: "OK", fallback: true }) + "\n"
    );
    // Intentionally omit findings.md as well

    const errs = validateRun(dir);
    const codes = errs.map((e) => e.code);
    expect(codes).toContain("MISSING_FILE");
    expect(codes).toContain("UNAUTHORIZED_FIXTURE_LICENSE");
    expect(codes).toContain("MOCK_LABELED_AS_REAL");
    expect(codes).toContain("ZERO_TESTS_COLLECTED");
    expect(codes).toContain("SCORE_MISSING_DENOMINATOR");
    expect(codes).toContain("UNDECLARED_FALLBACK");
  });
});
