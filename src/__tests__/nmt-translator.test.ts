import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  SmartFreeTranslator,
  GoogleFreeTranslator,
  GoogleChromeDictTranslator,
  mapGoogleLang,
  mapEdgeLang,
} from "@/lib/manga-translator/nmt-translator";

describe("SmartFreeTranslator (V18-Fix3 429 Circuit Breaker)", () => {
  beforeEach(()=>{vi.stubEnv("AI_LOCAL_ONLY","0")});
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    // Reset static cooldown timers between tests
    (GoogleFreeTranslator as any).rateLimitedUntil = 0;
    (GoogleChromeDictTranslator as any).rateLimitedUntil = 0;
  });

  it("maps language codes accurately for Google and Edge", () => {
    expect(mapGoogleLang("zh")).toBe("zh-CN");
    expect(mapGoogleLang("auto")).toBe("auto");
    expect(mapEdgeLang("zh-CN")).toBe("zh-Hans");
    expect(mapEdgeLang("zh-TW")).toBe("zh-Hant");
  });

  it("fails over immediately from GTX 429 to clients5 mirror and skips GTX on subsequent call", async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("translate.googleapis.com")) {
        return new Response("Sorry...", { status: 429 });
      }
      if (url.includes("clients5.google.com")) {
        return new Response(JSON.stringify(["Xin chào thế giới"]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not Found", { status: 404 });
    });

    // Call #1: GTX returns 429 -> flips circuit breaker -> clients5 succeeds with 0 GTX retries!
    const res1 = await SmartFreeTranslator.translateTexts(["Hello world"], "en", "vi");
    expect(res1).toEqual(["Xin chào thế giới"]);
    expect(calledUrls.filter((u) => u.includes("translate.googleapis.com")).length).toBe(1);
    expect(GoogleFreeTranslator.isAvailable()).toBe(false);

    // Call #2: GTX must be skipped completely (0 calls to translate.googleapis.com)
    calledUrls.length = 0;
    const res2 = await SmartFreeTranslator.translateTexts(["Hello world"], "en", "vi");
    expect(res2).toEqual(["Xin chào thế giới"]);
    expect(calledUrls.filter((u) => u.includes("translate.googleapis.com")).length).toBe(0);
    expect(calledUrls.filter((u) => u.includes("clients5.google.com")).length).toBe(1);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("parses clients5 auto-detect nested tuple response [[translated, detectedLang]]", async () => {
    (GoogleFreeTranslator as any).rateLimitedUntil = Date.now() + 60_000;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify([["Chương 1 Bắc Lăng Nguyên", "zh-CN"]]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const res = await SmartFreeTranslator.translateTexts(["第一章 北灵院"], "auto", "vi");
    expect(res).toEqual(["Chương 1 Bắc Lăng Nguyên"]);
  });

  it("short-circuits when sourceLang equals targetLang", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const res = await SmartFreeTranslator.translateTexts(["Giữ nguyên"], "vi", "vi");
    expect(res).toEqual(["Giữ nguyên"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
