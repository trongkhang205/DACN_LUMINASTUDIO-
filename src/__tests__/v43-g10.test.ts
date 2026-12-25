import { describe, it, expect } from "vitest";
import {
  summarizeCrawl,
  stableChapterSourceKey,
  claimExpiredLeaseItems,
  planIncrementalDelta,
  sanitizeCheckpointMetadata,
  mergeStoryMetadataPreservingEdits,
  type CrawlItemRecord,
} from "@/services/crawl-progress";

describe("V43 G10 — Resumable Crawl Progress, Stable Keys & Edit Preservation", () => {
  it("reproduces G02: 97/100 items with 2 failed + 1 invalid yields PARTIAL and blocks auto-publish", () => {
    const items: CrawlItemRecord[] = [];
    for (let i = 1; i <= 100; i++) {
      const status =
        i <= 5 ? "existing" : i === 52 ? "invalid" : i === 61 || i === 77 ? "failed" : "saved";
      items.push({ sourceKey: `src-ch-${i}`, order: i - 1, status });
    }
    const summary = summarizeCrawl(items);
    expect(summary.expected).toBe(100);
    expect(summary.existing).toBe(5);
    expect(summary.saved).toBe(92);
    expect(summary.invalid).toBe(1);
    expect(summary.failedIds).toEqual(["src-ch-52", "src-ch-61", "src-ch-77"]);
    expect(summary.complete).toBe(false);
    expect(summary.canAutoPublish).toBe(false);
    expect(summary.outcome).toBe("PARTIAL");

    // After recovering the 3 items -> 100/100 COMPLETE & canAutoPublish=true
    const recovered = items.map((it) =>
      summary.failedIds.includes(it.sourceKey) ? { ...it, status: "saved" as const } : it
    );
    const done = summarizeCrawl(recovered);
    expect(done.complete).toBe(true);
    expect(done.canAutoPublish).toBe(true);
    expect(done.outcome).toBe("COMPLETE");
  });

  it("reclaims only expired leases on restart and prevents duplicate claims on double resume", () => {
    const now = 100_000;
    const items: CrawlItemRecord[] = [
      { sourceKey: "ch-1", order: 0, status: "saved" },
      { sourceKey: "ch-2", order: 1, status: "pending", leaseOwner: "worker-A", leaseExpiresAtMs: now + 30_000 }, // active lease
      { sourceKey: "ch-3", order: 2, status: "pending", leaseOwner: "worker-dead", leaseExpiresAtMs: now - 5_000 }, // expired lease
      { sourceKey: "ch-4", order: 3, status: "failed", attempts: 1 },
    ];
    const claimed = claimExpiredLeaseItems(items, "worker-B", now, 60_000);
    expect(claimed.map((c) => c.sourceKey)).toEqual(["ch-3", "ch-4"]);
    expect(claimed[0].leaseOwner).toBe("worker-B");
    expect(claimed[1].attempts).toBe(2);

    // Double resume by worker-C while worker-B holds fresh leases -> 0 duplicate claims
    const updated = items.map((it) => claimed.find((c) => c.sourceKey === it.sourceKey) ?? it);
    const secondClaim = claimExpiredLeaseItems(updated, "worker-C", now + 1_000, 60_000);
    expect(secondClaim).toEqual([]);
  });

  it("computes incremental delta (updates ONLY 1 changed chapter out of 100), strips plaintext cookies, and preserves manual story edits", () => {
    const keyA = stableChapterSourceKey("https://example.org", "ch-10.5");
    const keyB = stableChapterSourceKey("https://example.org", "ch-extra-1");
    expect(keyA).not.toBe(keyB);

    const stored = new Map<string, string>([
      ["k1", "hash1"],
      ["k2", "hash2"],
      ["k3", "hash3"],
    ]);
    const delta = planIncrementalDelta(
      [
        { sourceKey: "k1", contentHash: "hash1" },
        { sourceKey: "k2", contentHash: "hash2-edited" },
        { sourceKey: "k3", contentHash: "hash3" },
        { sourceKey: "k4", contentHash: "hash4" },
      ],
      stored
    );
    expect(delta.unchangedKeys).toEqual(["k1", "k3"]);
    expect(delta.changedKeys).toEqual(["k2"]);
    expect(delta.newKeys).toEqual(["k4"]);

    const safeMeta = sanitizeCheckpointMetadata({
      url: "https://example.org/story",
      customCookie: "cf_clearance=SUPER_SECRET_COOKIE",
      authorization: "Bearer secret",
      crawlEngine: "auto",
    });
    expect("customCookie" in safeMeta).toBe(false);
    expect("authorization" in safeMeta).toBe(false);
    expect(safeMeta.url).toBe("https://example.org/story");

    const merged = mergeStoryMetadataPreservingEdits(
      {
        title: "Tên đã biên tập tay",
        author: "Tác giả sửa tay",
        description: "Mô tả biên tập viên",
        category: "Trinh Thám",
        tags: null,
      },
      {
        title: "Raw Scraped Title",
        author: "Scraper Author",
        description: "Raw description",
        category: "Hành Động",
        tags: "bí ẩn, sân ga",
      }
    );
    expect(merged.title).toBe("Tên đã biên tập tay");
    expect(merged.author).toBe("Tác giả sửa tay");
    expect(merged.description).toBe("Mô tả biên tập viên");
    expect(merged.category).toBe("Trinh Thám");
    expect(merged.tags).toBe("bí ẩn, sân ga"); // filled empty field only!
  });
});
