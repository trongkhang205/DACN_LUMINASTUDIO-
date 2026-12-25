import { describe, it, expect, afterEach } from "vitest";
import {
  assessCoverage,
  findAffectedDerivations,
  isV43CoverageEnabled,
  type SegmentResult,
} from "@/lib/content-coverage";
import { sameRevision, assertRevisionMatch, bumpEditRevision, type Revision } from "@/lib/content-revision";
import { checkTranslation } from "@/lib/translation-quality";

afterEach(() => {
  delete process.env.V43_COVERAGE;
});

describe("V43 G09 — Content Coverage & Revision Contracts", () => {
  it("returns PARTIAL with exact 2 missingIds when 3/5 IDs pass; 2 unknown IDs NEVER compensate for 2 missing IDs", () => {
    const expected = ["s1", "s2", "s3", "s4", "s5"];
    const results: SegmentResult[] = [
      { id: "s1", status: "COMPLETE", text: "Câu 1" },
      { id: "s2", status: "COMPLETE", text: "Câu 2" },
      { id: "s3", status: "COMPLETE", text: "Câu 3" },
      { id: "s3", status: "COMPLETE", text: "Câu 3 lặp" }, // duplicate
      { id: "unknown-a", status: "COMPLETE", text: "ID lạ A" }, // extra!
      { id: "unknown-b", status: "COMPLETE", text: "ID lạ B" }, // extra!
      { id: "s4", status: "COMPLETE", text: "   " }, // whitespace-only NOT accepted!
      { id: "s5", status: "FAILED", reason: "NMT_TIMEOUT" },
    ];
    const cov = assessCoverage(expected, results);
    expect(cov.status).toBe("PARTIAL");
    expect(cov.expected).toBe(5);
    expect(cov.accepted).toBe(3);
    expect(cov.missingIds).toEqual(["s4", "s5"]);
    expect(cov.duplicateIds).toEqual(["s3"]);
    expect(cov.unexpectedIds).toEqual(["unknown-a", "unknown-b"]);
  });

  it("emits REVIEW for empty expected list without proof, and NO_DIALOGUE only when verifiedNoDialogue=true", () => {
    expect(assessCoverage([], []).status).toBe("REVIEW");
    expect(assessCoverage([], [], { verifiedNoDialogue: true }).status).toBe("NO_DIALOGUE");
  });

  it("blocks concurrent save from a second tab holding an outdated revision (HTTP 409 / STALE)", () => {
    const initial: Revision = { sourceId: "ch-1", contentRevision: 2, glossaryRevision: 4, editRevision: 1 };
    expect(sameRevision(initial, { ...initial })).toBe(true);

    // Tab A saves successfully and bumps editRevision to 2
    const afterTabA = bumpEditRevision(initial);
    expect(sameRevision(initial, afterTabA)).toBe(false);

    // Tab B attempts to save using stale revision -> MUST return 409 / STALE
    const tabBCheck = assertRevisionMatch(initial, afterTabA);
    expect(tabBCheck.ok).toBe(false);
    if (!tabBCheck.ok) {
      expect(tabBCheck.httpStatus).toBe(409);
      expect(tabBCheck.outcome).toBe("STALE");
      expect(tabBCheck.reason).toContain("editRevision");
    }
  });

  it("marks ONLY linked downstream derivations when a single source segment changes", () => {
    const links = [
      { segmentId: "seg-1", translationIds: ["tr-1"], audioIds: ["aud-1"], eventIds: ["ev-1"], panelIds: ["p-1"] },
      { segmentId: "seg-2", translationIds: ["tr-2"], audioIds: ["aud-2"], eventIds: ["ev-2"], panelIds: ["p-2"] },
    ];
    const affected = findAffectedDerivations(["seg-1"], links);
    expect(affected.translationIds).toEqual(["tr-1"]);
    expect(affected.audioIds).toEqual(["aud-1"]);
    expect(affected.eventIds).toEqual(["ev-1"]);
    expect(affected.panelIds).toEqual(["p-1"]);
  });

  it("defaults V43_COVERAGE flag OFF while revision protection remains always active, and fixes CJK glossary numerals in checkTranslation", () => {
    expect(isV43CoverageEnabled()).toBe(false);
    process.env.V43_COVERAGE = "1";
    expect(isV43CoverageEnabled()).toBe(true);

    // Fix P1-G03-05: 四号站台 => Sân ga số 4 should NOT falsely fail numeric comparison!
    const failed = checkTranslation(
      ["不要把铜票交给四号站台，费用500元。"],
      ["Đừng giao vé đồng ở Sân ga số 4, phí 500 tệ."],
      "vi",
      [{ sourceTerm: "四号站台", targetTerm: "Sân ga số 4" }]
    );
    expect(failed).toEqual([]);
  });
});
