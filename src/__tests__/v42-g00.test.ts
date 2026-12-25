import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertV42Context, PROTECTED_DEMO_IDS } from "../../scripts/qa/v42-context.mjs";

describe("V42 G00 — Context guard & 3 protected demos", () => {
  it("rejectsSourceOrProtectedIds for source DB, prod port, source uploads, all 3 demo IDs, legacy QA id and non-empty build dir", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "v42-g00-"));
    const qaUploads = path.join(tmp, "qa-uploads");
    const emptyBuild = path.join(tmp, "web-empty");
    const nonEmptyBuild = path.join(tmp, "web-used");
    fs.mkdirSync(qaUploads, { recursive: true });
    fs.mkdirSync(emptyBuild, { recursive: true });
    fs.mkdirSync(nonEmptyBuild, { recursive: true });
    fs.writeFileSync(path.join(nonEmptyBuild, "marker.txt"), "used");

    const validCtx = {
      qaId: "20261225_140000_a1b2c3d4e5",
      dbName: "LuminaV42_QA_20261225_140000_a1b2c3d4e5",
      uploadsDir: qaUploads,
      port: 3098,
      projectId: "11111111-2222-4333-8444-555555555555",
      buildDir: emptyBuild,
    };

    try {
      expect(() => assertV42Context(validCtx)).not.toThrow();

      // Reject source DB
      expect(() => assertV42Context({ ...validCtx, dbName: "LuminaNovel" })).toThrow(/source DB/i);

      // Reject prod port 3000
      expect(() => assertV42Context({ ...validCtx, port: 3000 })).toThrow(/port/i);

      // Reject source public/uploads
      expect(() =>
        assertV42Context({ ...validCtx, uploadsDir: path.resolve("public", "uploads") })
      ).toThrow(/uploads/i);

      // Reject all 3 protected demo IDs
      expect(PROTECTED_DEMO_IDS).toHaveLength(3);
      for (const demoId of PROTECTED_DEMO_IDS) {
        expect(() => assertV42Context({ ...validCtx, projectId: demoId })).toThrow(/protected demo/i);
      }

      // Reject legacy V39/V40 QA ID alias
      expect(() =>
        assertV42Context({ ...validCtx, qaId: "20261224_110512_7a2ef187da" })
      ).toThrow(/legacy QA/i);

      // Reject non-empty build dir
      expect(() => assertV42Context({ ...validCtx, buildDir: nonEmptyBuild })).toThrow(/non-empty/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
