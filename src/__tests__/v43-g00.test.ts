import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import {
  assertQaContext,
  assertPortFree,
  extractSqlServerDatabaseName,
  resolveRealPathWithAncestors,
  PROTECTED_DEMO_IDS,
} from "../../scripts/qa/v43-context.mjs";

const RUN_ID = "20261225_112054_0b2133e58e";
const DB_NAME = `LuminaV43_QA_${RUN_ID}`;
const tempDirs: string[] = [];

function makeTempDir(prefix = "v43-g00-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort cleanup
    }
  }
});

function makeValidCtx(root: string, qaBase: string) {
  return {
    runId: RUN_ID,
    dbName: DB_NAME,
    observedDbName: DB_NAME,
    databaseUrl: `sqlserver://localhost:1433;database=${DB_NAME};user=sa;password=test`,
    sourceRoot: root,
    workspaceDir: path.join(qaBase, "web"),
    uploadsDir: path.join(qaBase, "qa-uploads"),
    audioCacheDir: path.join(qaBase, "qa-audio-cache"),
    buildDir: path.join(qaBase, "web", ".next"),
    webPort: 3098,
    aiPort: 8099,
  };
}

describe("V43 G00 — assertQaContext isolation guards", () => {
  it("accepts a cleanly isolated V43 QA context", () => {
    const sourceRoot = makeTempDir("v43-src-");
    const qaBase = makeTempDir("v43-qa-");
    const verified = assertQaContext(makeValidCtx(sourceRoot, qaBase));
    expect(verified.runId).toBe(RUN_ID);
    expect(verified.dbName).toBe(DB_NAME);
    expect(verified.webPort).toBe(3098);
    expect(verified.aiPort).toBe(8099);
  });

  it("rejects source database LuminaNovel and fake/mismatched QA database names", () => {
    const sourceRoot = makeTempDir("v43-src-");
    const qaBase = makeTempDir("v43-qa-");
    const base = makeValidCtx(sourceRoot, qaBase);

    expect(() => assertQaContext({ ...base, dbName: "LuminaNovel" })).toThrow(/source database|Refusing/i);
    expect(() => assertQaContext({ ...base, dbName: `LuminaV39_QA_${RUN_ID}` })).toThrow(/Refusing/i);
    expect(() => assertQaContext({ ...base, dbName: "LuminaV43_QA_fake" })).toThrow(/Refusing/i);
    expect(() => assertQaContext({ ...base, observedDbName: "LuminaNovel" })).toThrow(/DB_NAME/i);
    expect(() =>
      assertQaContext({
        ...base,
        databaseUrl: "sqlserver://localhost:1433;database=LuminaNovel;user=sa",
      })
    ).toThrow(/DATABASE_URL/i);
    expect(() =>
      extractSqlServerDatabaseName("sqlserver://localhost:1433;database=LuminaV43_QA_a;database=LuminaNovel")
    ).toThrow(/exactly one/i);
  });

  it("rejects legacy QA ID alias and invalid runId format", () => {
    const sourceRoot = makeTempDir("v43-src-");
    const qaBase = makeTempDir("v43-qa-");
    const base = makeValidCtx(sourceRoot, qaBase);

    expect(() =>
      assertQaContext({
        ...base,
        runId: "20261224_110512_7a2ef187da",
        dbName: "LuminaV43_QA_20261224_110512_7a2ef187da",
      })
    ).toThrow(/legacy QA id/i);
    expect(() => assertQaContext({ ...base, runId: "not-a-run-id" })).toThrow(/Invalid V43 runId/i);
  });

  it("rejects empty paths, source root, and source uploads/audio/next directories", () => {
    const sourceRoot = makeTempDir("v43-src-");
    const qaBase = makeTempDir("v43-qa-");
    const base = makeValidCtx(sourceRoot, qaBase);

    expect(() => assertQaContext({ ...base, uploadsDir: "" })).toThrow(/empty/i);
    expect(() => assertQaContext({ ...base, workspaceDir: "   " })).toThrow(/empty/i);
    expect(() => assertQaContext({ ...base, workspaceDir: sourceRoot })).toThrow(/source workspace/i);
    expect(() => assertQaContext({ ...base, uploadsDir: path.join(sourceRoot, "public", "uploads") })).toThrow(
      /source directory/i
    );
    expect(() =>
      assertQaContext({ ...base, uploadsDir: path.join(sourceRoot, "public", "uploads", "nested-not-created") })
    ).toThrow(/source directory/i);
    expect(() =>
      assertQaContext({ ...base, audioCacheDir: path.join(sourceRoot, "public", "audio", "cache", "sub") })
    ).toThrow(/source directory/i);
    expect(() => assertQaContext({ ...base, buildDir: path.join(sourceRoot, ".next") })).toThrow(/source directory/i);
  });

  it("rejects a Windows junction pointing to source uploads EVEN when nested child dir does not exist yet", () => {
    const sourceRoot = makeTempDir("v43-src-");
    const qaBase = makeTempDir("v43-qa-");
    const srcUploads = path.join(sourceRoot, "public", "uploads");
    fs.mkdirSync(srcUploads, { recursive: true });

    const junctionPath = path.join(qaBase, "sneaky-junction");
    let createdRealJunction = false;
    try {
      fs.symlinkSync(srcUploads, junctionPath, "junction");
      createdRealJunction = true;
    } catch {
      // Restricted sandbox may block creating junctions; verify ancestor resolution with deterministic realpath resolver below
      fs.mkdirSync(junctionPath, { recursive: true });
    }

    const nonExistentChild = path.join(junctionPath, "studio", "new-chapter-dir");
    expect(fs.existsSync(nonExistentChild)).toBe(false);

    const realSrcUploads = fs.realpathSync.native(srcUploads);
    const fsOpts = createdRealJunction
      ? {}
      : {
          realpathSync: (p: string) =>
            path.resolve(p).toLowerCase() === path.resolve(junctionPath).toLowerCase()
              ? realSrcUploads
              : fs.realpathSync.native(p),
        };

    const resolved = resolveRealPathWithAncestors(nonExistentChild, fsOpts);
    expect(resolved.toLowerCase()).toContain(realSrcUploads.toLowerCase());
    expect(resolved.toLowerCase()).toContain(path.join("studio", "new-chapter-dir").toLowerCase());

    const base = makeValidCtx(sourceRoot, qaBase);
    expect(() => assertQaContext({ ...base, uploadsDir: nonExistentChild, _fsOpts: fsOpts })).toThrow(
      /source directory/i
    );
  });

  it("rejects production ports and busy ports (both sync hint and live TCP check)", async () => {
    const sourceRoot = makeTempDir("v43-src-");
    const qaBase = makeTempDir("v43-qa-");
    const base = makeValidCtx(sourceRoot, qaBase);

    expect(() => assertQaContext({ ...base, webPort: 3000 })).toThrow(/port/i);
    expect(() => assertQaContext({ ...base, aiPort: 8001 })).toThrow(/port/i);
    expect(() => assertQaContext({ ...base, webPort: 3098, busyPorts: [3098] })).toThrow(/busy port/i);

    const srv = net.createServer();
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const addr = srv.address();
    const occupiedPort = typeof addr === "object" && addr ? addr.port : 0;
    try {
      // Pick an in-range port test if ephemeral fell inside 3050..3999, otherwise test on 3097 directly
      const testPort = occupiedPort >= 3050 && occupiedPort <= 3999 ? occupiedPort : 3097;
      if (testPort !== occupiedPort) {
        const srv2 = net.createServer();
        await new Promise<void>((resolve) => srv2.listen(testPort, "127.0.0.1", resolve));
        try {
          await expect(assertPortFree(testPort)).rejects.toThrow(/busy TCP port/i);
        } finally {
          await new Promise<void>((resolve) => srv2.close(() => resolve()));
        }
      } else {
        await expect(assertPortFree(testPort)).rejects.toThrow(/busy TCP port/i);
      }
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it("rejects protected demo project IDs AND child entity IDs belonging to protected demos", () => {
    const sourceRoot = makeTempDir("v43-src-");
    const qaBase = makeTempDir("v43-qa-");
    const base = makeValidCtx(sourceRoot, qaBase);

    for (const demoId of PROTECTED_DEMO_IDS) {
      expect(() => assertQaContext({ ...base, projectId: demoId })).toThrow(/protected demo/i);
    }

    const childPageId = "aaaa1111-2222-4333-8444-555566667777";
    const childCharId = "bbbb1111-2222-4333-8444-555566667777";
    expect(() =>
      assertQaContext({
        ...base,
        pageId: childPageId,
        protectedChildIds: [childPageId, childCharId],
      })
    ).toThrow(/protected demo/i);

    expect(() =>
      assertQaContext({
        ...base,
        entityIds: ["safe-id-1", childCharId],
        protectedChildIds: [childPageId, childCharId],
      })
    ).toThrow(/protected demo/i);
  });
});
