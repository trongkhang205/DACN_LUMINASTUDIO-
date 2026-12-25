/**
 * V43 G02 Scanner Reconciliation & Deterministic 100-Item Fixture Builder
 * - reconcile(expected, actual): compares ordered expected source items against actual saved DB items.
 * - Returns missingIds, duplicateIds, failedIds, existingIds, orderErrors, plus contentDriftIds.
 */
import { createHash } from "node:crypto";

export function contentDigest(text) {
  return createHash("sha256").update(String(text ?? "").trim()).digest("hex").slice(0, 16);
}

/**
 * Reconciles expected source catalog items against actual imported items.
 * Each expected item: { id: string, order: number, title?: string, contentHash?: string, preexisting?: boolean }
 * Each actual item: { id: string, order: number, status?: "SAVED"|"EXISTING"|"FAILED"|"SKIPPED", contentHash?: string }
 */
export function reconcile(expected, actual) {
  if (!Array.isArray(expected) || !Array.isArray(actual)) {
    throw new Error("reconcile(expected, actual) requires arrays");
  }

  const expectedById = new Map();
  const expectedOrderById = new Map();
  expected.forEach((item, idx) => {
    const id = String(item.id);
    expectedById.set(id, item);
    expectedOrderById.set(id, typeof item.order === "number" ? item.order : idx);
  });

  const seenCount = new Map();
  const duplicateIds = [];
  const failedIds = [];
  const existingIds = [];
  const savedIds = [];
  const actualValidOrdered = [];

  for (const row of actual) {
    const id = String(row.id);
    const prev = seenCount.get(id) ?? 0;
    seenCount.set(id, prev + 1);
    if (prev === 1) {
      duplicateIds.push(id);
    }

    const st = String(row.status ?? "SAVED").toUpperCase();
    if (st === "FAILED" || st === "ERROR" || st === "EMPTY" || st === "BROKEN_IMAGE") {
      failedIds.push(id);
    } else if (st === "EXISTING") {
      existingIds.push(id);
      actualValidOrdered.push(row);
    } else if (st === "SAVED" || st === "UPDATED") {
      savedIds.push(id);
      actualValidOrdered.push(row);
    }
  }

  const satisfiedSet = new Set([...existingIds, ...savedIds]);
  const failedSet = new Set(failedIds);
  const missingIds = [];
  for (const item of expected) {
    const id = String(item.id);
    if (!satisfiedSet.has(id)) {
      missingIds.push(id);
    }
  }

  // Order error check: among all items present in both expected and actualValidOrdered,
  // verify strictly monotonic expected order index
  const orderErrors = [];
  let lastExpOrder = -Infinity;
  const seenForOrder = new Set();
  for (const row of actualValidOrdered) {
    const id = String(row.id);
    if (seenForOrder.has(id) || !expectedOrderById.has(id)) continue;
    seenForOrder.add(id);
    const expOrder = expectedOrderById.get(id);
    if (expOrder < lastExpOrder) {
      orderErrors.push({ id, expectedOrder: expOrder, observedOrder: row.order });
    } else {
      lastExpOrder = expOrder;
    }
  }

  // Unexpected IDs not in expected list
  const unexpectedIds = actual
    .map((r) => String(r.id))
    .filter((id) => !expectedById.has(id));

  // Content drift check where both sides provide contentHash
  const contentDriftIds = [];
  for (const row of actualValidOrdered) {
    const exp = expectedById.get(String(row.id));
    if (exp?.contentHash && row.contentHash && exp.contentHash !== row.contentHash) {
      contentDriftIds.push(String(row.id));
    }
  }

  return {
    expectedCount: expected.length,
    savedCount: savedIds.length,
    existingCount: existingIds.length,
    missingIds,
    duplicateIds,
    failedIds: [...failedSet],
    existingIds,
    orderErrors,
    unexpectedIds,
    contentDriftIds,
    complete:
      missingIds.length === 0 &&
      duplicateIds.length === 0 &&
      failedIds.length === 0 &&
      orderErrors.length === 0 &&
      unexpectedIds.length === 0,
  };
}

/**
 * Generates the exact deterministic 100-item synthetic catalog required by V43 G02:
 * - Includes chapter 10.5, extra side story, two duplicate titles ("Đêm Mưa Trên Sân Ga"),
 *   multi-page chapter, broken image chapter, empty content chapter,
 *   5 preexisting IDs, 2 distinct fetch errors (HTTP 503 & timeout), and 93 valid new items.
 * - Includes clean body text alongside a realistic ad-like phrase that MUST NOT be stripped
 *   (e.g., "cửa hàng quảng cáo cũ ở góc ga" — dialogue/prose, not an ad banner).
 */
export function buildG02SyntheticCatalog() {
  const items = [];
  for (let i = 1; i <= 100; i++) {
    const seq = String(i).padStart(3, "0");
    let id = `src-ch-${seq}`;
    let title = `Chương ${i}: Dấu vết sân ga #${i}`;
    let kind = "normal";
    let preexisting = i <= 5;
    let fetchError = null;
    let pages = 1;
    let brokenImage = false;
    let emptyContent = false;

    if (i === 11) {
      id = "src-ch-010-5";
      title = "Chương 10.5: Nhật ký chiếc vé đồng";
      kind = "decimal_10_5";
    } else if (i === 12) {
      id = "src-ch-extra-01";
      title = "Ngoại truyện: Giọng nói qua bộ đàm";
      kind = "extra_side_story";
    } else if (i === 25 || i === 26) {
      title = "Chương 25: Đêm Mưa Trên Sân Ga"; // two chapters sharing identical title
      kind = i === 25 ? "duplicate_title_a" : "duplicate_title_b";
    } else if (i === 35) {
      kind = "multi_page";
      pages = 3;
    } else if (i === 48) {
      kind = "broken_image";
      brokenImage = true;
    } else if (i === 52) {
      kind = "empty_content";
      emptyContent = true;
    } else if (i === 61) {
      fetchError = "HTTP_503";
      kind = "fetch_error_503";
    } else if (i === 77) {
      fetchError = "TIMEOUT";
      kind = "fetch_error_timeout";
    }

    // Notice: valid count = 5 preexisting + 2 fetch errors + 93 remaining = 100 items total
    // (broken_image & empty_content are tested as edge items in the 93 new items, with clear flags)
    const cleanText = emptyContent
      ? ""
      : `An cầm chiếc vé đồng đứng dưới biển quảng cáo cũ ở sân ga số 4 lúc 00:17. Minh gọi qua radio từ toa số 2 ở mục ${id}. Nội dung chương ${title} có đủ ngữ cảnh để kiểm tra đối soát toàn vẹn và không được lọc nhầm câu văn có chữ quảng cáo.`;

    items.push({
      id,
      order: i - 1,
      sourceUrl: `http://127.0.0.1/fixture/story-v43/${id}`,
      title,
      kind,
      preexisting,
      fetchError,
      pages,
      brokenImage,
      emptyContent,
      content: cleanText,
      contentHash: contentDigest(cleanText),
    });
  }
  return items;
}
