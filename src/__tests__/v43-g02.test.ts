import { describe, it, expect } from "vitest";
import { reconcile, buildG02SyntheticCatalog } from "../../scripts/qa/v43-scanner.mjs";

describe("V43 G02 — Scanner reconcile(expected, actual) & 100-item catalog", () => {
  it("builds the exact 100-item synthetic fixture with all required G02 edge cases", () => {
    const items = buildG02SyntheticCatalog();
    expect(items).toHaveLength(100);
    expect(items.filter((x) => x.preexisting)).toHaveLength(5);
    expect(items.filter((x) => x.fetchError)).toHaveLength(2);
    expect(items.some((x) => x.kind === "decimal_10_5")).toBe(true);
    expect(items.some((x) => x.kind === "extra_side_story")).toBe(true);
    expect(items.filter((x) => x.title === "Chương 25: Đêm Mưa Trên Sân Ga")).toHaveLength(2);
    expect(items.some((x) => x.pages === 3)).toBe(true);
    expect(items.some((x) => x.brokenImage)).toBe(true);
    expect(items.some((x) => x.emptyContent)).toBe(true);
  });

  it("detects missingIds, duplicateIds, failedIds, existingIds, and orderErrors accurately", () => {
    const expected = [
      { id: "c1", order: 0, contentHash: "h1" },
      { id: "c10.5", order: 1, contentHash: "h2" },
      { id: "c-extra", order: 2, contentHash: "h3" },
      { id: "c2", order: 3, contentHash: "h4" },
      { id: "c3", order: 4, contentHash: "h5" },
    ];
    const actual = [
      { id: "c1", order: 0, status: "EXISTING", contentHash: "h1" },
      { id: "c2", order: 1, status: "SAVED", contentHash: "h4" },
      { id: "c10.5", order: 2, status: "SAVED", contentHash: "h2" }, // out of order!
      { id: "c10.5", order: 3, status: "SAVED", contentHash: "h2" }, // duplicate!
      { id: "c-extra", order: 4, status: "FAILED" }, // failed -> also missing!
      // c3 silently missing!
    ];
    const r = reconcile(expected, actual);
    expect(r.existingIds).toEqual(["c1"]);
    expect(r.duplicateIds).toEqual(["c10.5"]);
    expect(r.failedIds).toEqual(["c-extra"]);
    expect(r.missingIds).toEqual(["c-extra", "c3"]);
    expect(r.orderErrors).toHaveLength(1);
    expect(r.orderErrors[0].id).toBe("c10.5");
    expect(r.complete).toBe(false);
  });

  it("reconciles all 100 items cleanly when failures are recovered and only 1 changed item is updated", () => {
    const catalog = buildG02SyntheticCatalog();
    // Pass 1: 5 existing, 2 fetch errors, 1 empty content -> 3 missing/failed, NOT complete
    const pass1Actual = catalog.map((item, idx) => {
      if (item.preexisting) return { id: item.id, order: idx, status: "EXISTING", contentHash: item.contentHash };
      if (item.fetchError || item.emptyContent) return { id: item.id, order: idx, status: "FAILED" };
      return { id: item.id, order: idx, status: "SAVED", contentHash: item.contentHash };
    });
    const r1 = reconcile(catalog, pass1Actual);
    expect(r1.existingIds).toHaveLength(5);
    expect(r1.failedIds).toHaveLength(3);
    expect(r1.missingIds).toHaveLength(3);
    expect(r1.duplicateIds).toHaveLength(0);
    expect(r1.orderErrors).toHaveLength(0);
    expect(r1.complete).toBe(false);

    // Pass 2: after fixing sources & resuming -> 100/100 satisfied, 0 duplicates, 0 order errors
    const pass2Actual = catalog.map((item, idx) => ({
      id: item.id,
      order: idx,
      status: item.preexisting ? "EXISTING" : "SAVED",
      contentHash: item.contentHash,
    }));
    const r2 = reconcile(catalog, pass2Actual);
    expect(r2.complete).toBe(true);
    expect(r2.missingIds).toHaveLength(0);
    expect(r2.duplicateIds).toHaveLength(0);
    expect(r2.orderErrors).toHaveLength(0);
    expect(r2.contentDriftIds).toHaveLength(0);
  });
});
