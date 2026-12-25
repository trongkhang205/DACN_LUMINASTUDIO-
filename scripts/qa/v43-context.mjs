import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { createHash } from "node:crypto";

export const RUN_ID_RE = /^\d{8}_\d{6}_[a-f0-9]{10}$/;

export const PROTECTED_DEMO_IDS = Object.freeze([
  "348ce9d3-e705-4555-ae68-16de7b09b625", // Phá Vây Hủy Diệt (Breakout Protocol)
  "77913623-5454-4f11-a7e6-a581d3ba68a6", // Thanh Vân Tử Lôi Kiếm (Demo V30)
  "817374c0-1f13-4e81-a0aa-8a0b5030c7c0", // Chuyến tàu lúc 0 giờ 17 (V40 G14)
  "069c6237-49fe-4ffc-9f78-62f8489b195e", // Bến Đêm 00:17 — Bản V42
]);

export const REQUIRED_SOURCE_DB_DEMO_IDS = Object.freeze([
  "348ce9d3-e705-4555-ae68-16de7b09b625",
  "77913623-5454-4f11-a7e6-a581d3ba68a6",
]);

export const PROTECTED_DEMO_ID_SET = new Set(PROTECTED_DEMO_IDS.map((id) => id.toLowerCase()));

export const LEGACY_QA_IDS = new Set(["20261224_110512_7a2ef187da"]);

export const FORBIDDEN_PORTS = new Set([1433, 3000, 8001, 8002, 11434, 18093]);

function normalizeWinPath(p) {
  return path.resolve(p).replace(/[\\/]+$/, "").toLowerCase();
}

function isSameOrInside(candidate, root) {
  const a = normalizeWinPath(candidate);
  const b = normalizeWinPath(root);
  return a === b || a.startsWith(b + path.sep.toLowerCase());
}

/**
 * Resolves the true filesystem path even when leaf directories do not exist yet,
 * by walking up to the nearest existing ancestor, resolving symlinks/junctions
 * via fs.realpathSync.native, and rejoining the remaining segments.
 */
export function resolveRealPathWithAncestors(targetPath, opts = {}) {
  if (typeof targetPath !== "string" || !targetPath.trim()) {
    throw new Error("Refusing empty filesystem path");
  }
  const existsFn = opts.existsSync ?? fs.existsSync;
  const realpathFn = opts.realpathSync ?? fs.realpathSync.native;
  const abs = path.resolve(targetPath.trim());
  const tail = [];
  let cursor = abs;
  while (!existsFn(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    tail.unshift(path.basename(cursor));
    cursor = parent;
  }
  const resolvedBase = existsFn(cursor) ? realpathFn(cursor) : cursor;
  return tail.length > 0 ? path.join(resolvedBase, ...tail) : resolvedBase;
}

export function extractSqlServerDatabaseName(databaseUrl) {
  if (typeof databaseUrl !== "string" || !databaseUrl.trim()) {
    throw new Error("Refusing empty DATABASE_URL");
  }
  const matches = [...databaseUrl.matchAll(/(?:^|;)\s*(?:database|initial catalog)\s*=\s*([^;]+)/gi)];
  if (matches.length !== 1) {
    throw new Error(`DATABASE_URL must declare exactly one database name, found ${matches.length}`);
  }
  return matches[0][1].trim();
}

export function assertPortFreeSyncHint(port, busyPorts, kind = "web") {
  const num = Number(port);
  const inRange = kind === "ai" ? num >= 8050 && num <= 8999 : num >= 3050 && num <= 3999;
  if (!Number.isInteger(num) || !inRange || FORBIDDEN_PORTS.has(num)) {
    throw new Error(`Refusing production or out-of-range ${kind} QA port: ${port}`);
  }
  if (busyPorts && new Set([...busyPorts].map(Number)).has(num)) {
    throw new Error(`Refusing busy port: ${num}`);
  }
  return num;
}

export async function isPortFree(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => {
      srv.close(() => resolve(true));
    });
    srv.listen(Number(port), host);
  });
}

export async function assertPortFree(port, host = "127.0.0.1", kind = "web") {
  assertPortFreeSyncHint(port, null, kind);
  const free = await isPortFree(port, host);
  if (!free) {
    throw new Error(`Refusing busy TCP port ${host}:${port}`);
  }
  return Number(port);
}

/**
 * Verifies a V43 QA context BEFORE any write, clone, build, or server launch.
 * Returns a normalized verified context object or throws an Error immediately.
 */
export function assertQaContext(ctx) {
  if (!ctx || typeof ctx !== "object") {
    throw new Error("QA context must be an object");
  }

  const runId = String(ctx.runId ?? "").trim();
  if (!RUN_ID_RE.test(runId)) {
    throw new Error(`Invalid V43 runId format: "${runId}"`);
  }
  if (LEGACY_QA_IDS.has(runId)) {
    throw new Error(`Refusing legacy QA id alias: "${runId}"`);
  }

  const expectedDb = `LuminaV43_QA_${runId}`;
  const dbName = String(ctx.dbName ?? "").trim();
  if (!dbName || /^LuminaNovel$/i.test(dbName) || dbName !== expectedDb) {
    throw new Error(`Refusing non-matching or source database "${dbName}" (expected "${expectedDb}")`);
  }

  if (ctx.observedDbName !== undefined) {
    const observed = String(ctx.observedDbName ?? "").trim();
    if (observed !== expectedDb) {
      throw new Error(`Refusing DB_NAME() mismatch: observed "${observed}", expected "${expectedDb}"`);
    }
  }

  if (ctx.databaseUrl !== undefined) {
    const urlDb = extractSqlServerDatabaseName(ctx.databaseUrl);
    if (urlDb !== expectedDb) {
      throw new Error(`Refusing DATABASE_URL pointing to "${urlDb}" instead of "${expectedDb}"`);
    }
  }

  const fsOpts = ctx._fsOpts ?? {};
  const sourceRoot = resolveRealPathWithAncestors(ctx.sourceRoot ?? process.cwd(), fsOpts);
  const forbiddenDirs = [
    path.join(sourceRoot, "public", "uploads"),
    path.join(sourceRoot, "public", "audio", "cache"),
    path.join(sourceRoot, ".next"),
  ];

  const workspaceDir = resolveRealPathWithAncestors(ctx.workspaceDir, fsOpts);
  if (normalizeWinPath(workspaceDir) === normalizeWinPath(sourceRoot)) {
    throw new Error(`Refusing source workspace as QA workspace: ${workspaceDir}`);
  }
  for (const forbidden of forbiddenDirs) {
    if (isSameOrInside(workspaceDir, forbidden)) {
      throw new Error(`Refusing QA workspace inside forbidden source directory: ${workspaceDir}`);
    }
  }

  const uploadsDir = resolveRealPathWithAncestors(ctx.uploadsDir, fsOpts);
  for (const forbidden of forbiddenDirs) {
    if (isSameOrInside(uploadsDir, forbidden)) {
      throw new Error(`Refusing uploadsDir pointing to source directory: ${uploadsDir}`);
    }
  }

  const audioCacheDir = ctx.audioCacheDir ? resolveRealPathWithAncestors(ctx.audioCacheDir, fsOpts) : null;
  if (audioCacheDir) {
    for (const forbidden of forbiddenDirs) {
      if (isSameOrInside(audioCacheDir, forbidden)) {
        throw new Error(`Refusing audioCacheDir pointing to source directory: ${audioCacheDir}`);
      }
    }
  }

  const buildDir = ctx.buildDir ? resolveRealPathWithAncestors(ctx.buildDir, fsOpts) : null;
  if (buildDir) {
    for (const forbidden of forbiddenDirs) {
      if (isSameOrInside(buildDir, forbidden)) {
        throw new Error(`Refusing buildDir pointing to source directory: ${buildDir}`);
      }
    }
    if (ctx.requireEmptyBuildDir && fs.existsSync(buildDir) && fs.readdirSync(buildDir).length > 0) {
      throw new Error(`Refusing non-empty buildDir: ${buildDir}`);
    }
  }

  const webPort = assertPortFreeSyncHint(ctx.webPort, ctx.busyPorts);
  let aiPort = null;
  if (ctx.aiPort !== undefined && ctx.aiPort !== null) {
    const ap = Number(ctx.aiPort);
    if (!Number.isInteger(ap) || ap < 8050 || ap > 8999 || FORBIDDEN_PORTS.has(ap)) {
      throw new Error(`Refusing production or out-of-range AI QA port: ${ctx.aiPort}`);
    }
    if (ctx.busyPorts && new Set([...ctx.busyPorts].map(Number)).has(ap)) {
      throw new Error(`Refusing busy AI QA port: ${ap}`);
    }
    aiPort = ap;
  }

  // Protected demo check — both top-level project IDs AND child entity IDs (pages, chapters, characters)
  const blockedIds = new Set(PROTECTED_DEMO_ID_SET);
  if (ctx.protectedChildIds) {
    for (const cid of ctx.protectedChildIds) {
      if (cid) blockedIds.add(String(cid).trim().toLowerCase());
    }
  }

  const candidateIds = [
    ctx.projectId,
    ctx.targetId,
    ctx.chapterId,
    ctx.pageId,
    ctx.characterId,
    ...(Array.isArray(ctx.entityIds) ? ctx.entityIds : []),
  ]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
    .map((v) => String(v).trim().toLowerCase());

  for (const cid of candidateIds) {
    if (blockedIds.has(cid)) {
      throw new Error(`Refusing write operation targeting protected demo or demo child ID: ${cid}`);
    }
  }

  return Object.freeze({
    runId,
    dbName,
    sourceRoot,
    workspaceDir,
    uploadsDir,
    audioCacheDir,
    buildDir,
    webPort,
    aiPort,
    verifiedAtUtc: new Date().toISOString(),
  });
}

/**
 * Takes a deterministic read-only SHA-256 snapshot of all 3 protected demos,
 * their child entity IDs (for blocking child writes), and referenced upload files.
 */
export async function snapshotProtectedDemos(prismaClient, uploadsRoot) {
  const ordered = { orderBy: { id: "asc" } };
  const rows = await prismaClient.studioProject.findMany({
    where: { id: { in: [...PROTECTED_DEMO_IDS] } },
    ...ordered,
    include: {
      pages: ordered,
      comicChapters: ordered,
      characters: ordered,
      novelChapters: ordered,
    },
  });

  const foundIds = new Set(rows.map((r) => r.id.toLowerCase()));
  for (const reqId of REQUIRED_SOURCE_DB_DEMO_IDS) {
    assert.ok(foundIds.has(reqId.toLowerCase()), `Required permanent demo missing from DB: ${reqId}`);
  }
  const missingOptionalProtectedIds = PROTECTED_DEMO_IDS.filter((id) => !foundIds.has(id.toLowerCase()));

  const demos = [];
  const protectedChildIds = [];

  for (const row of rows) {
    const { views, likesCount, updatedAt, ...stableMeta } = row;
    const digest = createHash("sha256").update(JSON.stringify(stableMeta)).digest("hex");

    const childIds = [
      ...row.comicChapters.map((c) => c.id),
      ...row.pages.map((p) => p.id),
      ...row.characters.map((ch) => ch.id),
      ...row.novelChapters.map((nc) => nc.id),
    ].sort();
    protectedChildIds.push(...childIds);

    const fileHashes = {};
    let verifiedFiles = 0;
    let missingFiles = 0;

    if (uploadsRoot) {
      const urls = new Set();
      if (row.coverUrl) urls.add(row.coverUrl);
      if (row.coverImage) urls.add(row.coverImage);
      for (const p of row.pages) {
        if (p.composedImageUrl) urls.add(p.composedImageUrl);
      }
      for (const ch of row.characters) {
        if (ch.avatarUrl) urls.add(ch.avatarUrl);
      }

      for (const rawUrl of [...urls].sort()) {
        const clean = String(rawUrl).split("?")[0];
        const rel = clean.startsWith("/api/uploads/")
          ? clean.slice("/api/uploads/".length)
          : clean.startsWith("/uploads/")
          ? clean.slice("/uploads/".length)
          : "";
        if (!rel) continue;
        const abs = path.resolve(uploadsRoot, rel);
        if (fs.existsSync(abs)) {
          fileHashes[rel] = createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
          verifiedFiles += 1;
        } else {
          missingFiles += 1;
        }
      }
    }

    demos.push({
      id: row.id,
      title: row.title,
      isPublic: row.isPublic,
      chapters: row.comicChapters.length,
      pages: row.pages.length,
      characters: row.characters.length,
      novelChapters: row.novelChapters.length,
      childIdCount: childIds.length,
      digest,
      verifiedFiles,
      missingFiles,
      fileHashesDigest: createHash("sha256").update(JSON.stringify(fileHashes)).digest("hex"),
      counters: { views, likesCount, updatedAt },
    });
  }

  const combinedDigest = createHash("sha256")
    .update(JSON.stringify(demos.map(({ id, digest, fileHashesDigest }) => ({ id, digest, fileHashesDigest }))))
    .digest("hex");

  return {
    capturedAtUtc: new Date().toISOString(),
    demoCount: demos.length,
    missingOptionalProtectedIds,
    combinedDigest,
    protectedChildIds: [...new Set(protectedChildIds)].sort(),
    demos,
  };
}
