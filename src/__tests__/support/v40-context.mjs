import assert from "node:assert/strict";
import path from "node:path";

const protectedIds = new Set([
  "348ce9d3-e705-4555-ae68-16de7b09b625",
  "77913623-5454-4f11-a7e6-a581d3ba68a6",
]);

// Pass SELECT DB_NAME() and the native realpath, never a user-supplied alias.
export function assertQaContext({id, db, uploads, projectId}) {
  assert.match(id, /^\d{8}_\d{6}_[a-f0-9]{10}$/);
  assert.equal(db, "LuminaV39_QA_" + id);
  assert.equal(uploads, path.resolve("backups", id, "qa-uploads"));
  assert.match(projectId, /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i);
  assert.ok(!protectedIds.has(projectId.toLowerCase()), "Protected demo");
}
