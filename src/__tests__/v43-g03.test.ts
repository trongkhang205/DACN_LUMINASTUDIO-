import { describe, it, expect } from "vitest";
import { scoreTranslation, buildG03Corpus } from "../../scripts/qa/v43-novel.mjs";

describe("V43 G03 — scoreTranslation(sourceSegments, results, glossary)", () => {
  it("scores exact glossary hits, missing segments, repeated IDs, negation drops, number mismatch, and script leaks", () => {
    const glossary = [
      { sourceTerm: "brass ticket", targetTerm: "vé đồng" },
      { sourceTerm: "Platform 4", targetTerm: "Sân ga số 4" },
    ];
    const source = [
      { id: "s1", lang: "en", text: "An must not drop the brass ticket at Platform 4 with 500 coins." },
      { id: "s2", lang: "zh-CN", text: "不要忘记。" },
      { id: "s3", lang: "en", text: "Minh waited at Platform 4." },
    ];
    const results = [
      { id: "s1", status: "OK", text: "An hãy giữ vé đồng ở Sân ga số 4 với 50 đồng." }, // missed negation + wrong number 500->50!
      { id: "s1", status: "OK", text: "duplicate" }, // repeated ID!
      { id: "s2", status: "OK", text: "Đừng quên 忘记." }, // Hanzi leak!
      // s3 missing!
    ];
    const score = scoreTranslation(source, results, glossary, { targetLang: "vi" });
    expect(score.missingIds).toEqual(["s3"]);
    expect(score.repeatedIds).toEqual(["s1"]);
    expect(score.termTotal).toBe(2); // s3 was missing before glossary scan; s1 had 2 terms
    expect(score.termHits).toBe(2);
    expect(score.passedThreshold).toBe(false);

    const s1Review = score.needsReview.find((r) => r.id === "s1");
    expect(s1Review?.reasons).toContain("POSSIBLE_NEGATION_INVERSION");
    expect(s1Review?.reasons.some((r) => r.startsWith("NUMBER_MISMATCH"))).toBe(true);
    const s2Review = score.needsReview.find((r) => r.id === "s2");
    expect(s2Review?.reasons).toContain("FOREIGN_SCRIPT_LEAK");
  });

  it("passes cleanly when all 4 languages (ZH/JA/KO/EN -> VI) preserve terms, numbers, and negation", () => {
    const { glossary, multilingualSamples, chapters } = buildG03Corpus();
    expect(glossary).toHaveLength(20);
    expect(chapters).toHaveLength(10);
    expect(chapters.filter((c) => c.split === "holdout")).toHaveLength(2);

    const results = multilingualSamples.map((s) => ({
      id: s.id,
      status: "OK",
      text: s.refVi,
    }));
    const score = scoreTranslation(multilingualSamples, results, glossary, { targetLang: "vi" });
    expect(score.missingIds).toEqual([]);
    expect(score.repeatedIds).toEqual([]);
    expect(score.glossaryHitRate).toBe(1);
    expect(score.termTotal).toBeGreaterThanOrEqual(8);
    expect(score.needsReview).toEqual([]);
    expect(score.passedThreshold).toBe(true);
  });
});
