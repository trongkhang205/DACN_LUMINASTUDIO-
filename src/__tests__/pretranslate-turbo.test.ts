import { describe, it, expect } from "vitest";
import {
  ALL_MANGA_PRETRANSLATE_LANGS,
  resolvePreTranslateLangList,
  sliceIntoBatches,
} from "@/services/MangaPreTranslateManager";

describe("MangaPreTranslateManager Turbo Scheduling (V21)", () => {
  it("expands 'all' into all 10 supported languages starting with 'vi' for GPU base pass", () => {
    const res = resolvePreTranslateLangList("all");
    expect(res.label).toBe("ALL (10 NN)");
    expect(res.langs.length).toBe(10);
    expect(res.langs[0]).toBe("vi");
    expect(res.langs).toEqual([...ALL_MANGA_PRETRANSLATE_LANGS]);
  });

  it("resolves single target languages cleanly and defaults empty input to 'vi'", () => {
    expect(resolvePreTranslateLangList("ja")).toEqual({ label: "ja", langs: ["ja"] });
    expect(resolvePreTranslateLangList("th")).toEqual({ label: "th", langs: ["th"] });
    expect(resolvePreTranslateLangList("")).toEqual({ label: "vi", langs: ["vi"] });
  });

  it("slices chapter pages into balanced batches of size 4 (GPU pass) and 6 (secondary langs)", () => {
    const pages = Array.from({ length: 14 }, (_, i) => i);
    const b4 = sliceIntoBatches(pages, 4);
    expect(b4.map((b) => b.length)).toEqual([4, 4, 4, 2]);

    const b6 = sliceIntoBatches(pages, 6);
    expect(b6.map((b) => b.length)).toEqual([6, 6, 2]);
  });
});
