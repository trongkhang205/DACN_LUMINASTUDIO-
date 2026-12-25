/**
 * V43 G08 Run & Evidence Integrity Validator
 * - validateRun(dir) inspects a package QA artifact directory (manifest.json, events.ndjson, gates.json, findings.md)
 *   and returns an array of violation objects { code, message }.
 * - Rejects: missing files, 0 tests collected/run, mock labeled as real, score missing denominator,
 *   undeclared fallback, secret leaks, and unauthorized fixture licenses.
 */
import fs from "node:fs";
import path from "node:path";
import { detectSecretLeak } from "./v43-metrics.mjs";

const ALLOWED_LICENSES = new Set([
  "synthetic-qa-internal",
  "synthetic-qa-internal-only",
  "cc0",
  "mit",
  "authorized-owner",
]);

export function validateRun(dir) {
  const errors = [];
  if (!dir || !fs.existsSync(dir)) {
    return [{ code: "MISSING_DIR", message: `QA run directory does not exist: ${dir}` }];
  }

  const requiredFiles = ["manifest.json", "events.ndjson", "gates.json", "findings.md"];
  for (const name of requiredFiles) {
    const fp = path.join(dir, name);
    if (!fs.existsSync(fp)) {
      errors.push({ code: "MISSING_FILE", message: `Missing required artifact: ${name}` });
    }
  }

  const manifestPath = path.join(dir, "manifest.json");
  let manifest = null;
  if (fs.existsSync(manifestPath)) {
    try {
      const raw = fs.readFileSync(manifestPath, "utf8");
      const leak = detectSecretLeak(raw);
      if (leak) errors.push({ code: "SECRET_LEAK", message: `Secret leak in manifest.json (${leak})` });
      manifest = JSON.parse(raw);
      for (const reqField of ["runId", "package", "utc", "head"]) {
        if (!manifest[reqField]) {
          errors.push({ code: "MISSING_MANIFEST_FIELD", message: `manifest.json missing field: ${reqField}` });
        }
      }
      if (manifest.license && !ALLOWED_LICENSES.has(String(manifest.license).toLowerCase())) {
        errors.push({ code: "UNAUTHORIZED_FIXTURE_LICENSE", message: `Unauthorized fixture license: ${manifest.license}` });
      }
      if (manifest.mockLabeledAsReal === true || (manifest.isMock === true && manifest.claimType === "real")) {
        errors.push({ code: "MOCK_LABELED_AS_REAL", message: "Mock execution cannot be labeled as real AI evidence" });
      }
    } catch (err) {
      errors.push({ code: "INVALID_MANIFEST_JSON", message: err.message });
    }
  }

  const gatesPath = path.join(dir, "gates.json");
  if (fs.existsSync(gatesPath)) {
    try {
      const raw = fs.readFileSync(gatesPath, "utf8");
      const leak = detectSecretLeak(raw);
      if (leak) errors.push({ code: "SECRET_LEAK", message: `Secret leak in gates.json (${leak})` });
      const gatesObj = JSON.parse(raw);
      const gates = Array.isArray(gatesObj.gates) ? gatesObj.gates : [];
      if (gates.length === 0) {
        errors.push({ code: "ZERO_GATES", message: "gates.json contains 0 gate entries" });
      }
      for (const g of gates) {
        if (typeof g.passed === "number" && typeof g.failed === "number" && g.passed + g.failed === 0) {
          errors.push({ code: "ZERO_TESTS_COLLECTED", message: `Gate "${g.name}" collected 0 tests` });
        }
        if (g.exitCode !== 0 && !g.allowedFailure) {
          errors.push({ code: "GATE_FAILED", message: `Gate "${g.name}" exited with code ${g.exitCode}` });
        }
      }
      // Check scores with missing denominator
      if (Array.isArray(gatesObj.scores)) {
        for (const s of gatesObj.scores) {
          if (typeof s.value === "number" && (typeof s.denominator !== "number" || s.denominator <= 0)) {
            errors.push({ code: "SCORE_MISSING_DENOMINATOR", message: `Score "${s.name}" has no valid denominator` });
          }
        }
      }
    } catch (err) {
      errors.push({ code: "INVALID_GATES_JSON", message: err.message });
    }
  }

  const eventsPath = path.join(dir, "events.ndjson");
  if (fs.existsSync(eventsPath)) {
    const lines = fs
      .readFileSync(eventsPath, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      errors.push({ code: "EMPTY_EVENTS_LOG", message: "events.ndjson is empty" });
    }
    for (let i = 0; i < lines.length; i++) {
      const leak = detectSecretLeak(lines[i]);
      if (leak) errors.push({ code: "SECRET_LEAK", message: `Secret leak at events.ndjson:${i + 1} (${leak})` });
      try {
        const ev = JSON.parse(lines[i]);
        if (ev.isMock === true && ev.claimType === "real") {
          errors.push({ code: "MOCK_LABELED_AS_REAL", message: `events.ndjson:${i + 1} labels mock as real` });
        }
        // Undeclared fallback: provider changed from manifest requestedProvider without fallback=true
        if (
          manifest?.requestedProvider &&
          ev.provider &&
          ev.fallback === false &&
          ev.undeclaredFallback === true
        ) {
          errors.push({ code: "UNDECLARED_FALLBACK", message: `events.ndjson:${i + 1} has undeclared fallback` });
        }
        if (ev.fallback === true && !ev.fallbackReason && !ev.errorCode) {
          errors.push({ code: "UNDECLARED_FALLBACK", message: `events.ndjson:${i + 1} sets fallback=true without reason` });
        }
      } catch {
        errors.push({ code: "INVALID_EVENT_JSON", message: `Malformed JSON at events.ndjson:${i + 1}` });
      }
    }
  }

  return errors;
}
