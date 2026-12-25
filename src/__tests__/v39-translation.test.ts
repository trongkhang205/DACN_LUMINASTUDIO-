import {expect, it, vi} from "vitest";
import {POST} from "@/app/api/translate/text/route";
import {audioTextKey, getChapterText, getCachedChapterTranslation, saveCachedChapterTranslation} from "@/lib/chapter-translation-cache";

const {translate, ai, tx} = vi.hoisted(()=>({
  translate:vi.fn(async (lines: string[])=>lines.map(()=>"Bản dịch thử")),
  ai:vi.fn(async (_input: string, _history: unknown, opts:{onProvider:(name:string)=>void})=>{
    opts.onProvider("ollama:fixture");
    return "Kết quả";
  }),
  tx:{$queryRaw:vi.fn(), $executeRaw:vi.fn()},
}));
vi.mock("@/lib/prisma",()=>({prisma:{...tx,$transaction:(fn:(client:object)=>unknown)=>fn(tx)}}));
vi.mock("@/lib/gemini",()=>({askGemini:ai}));
vi.mock("@/lib/manga-translator/nmt-translator",()=>({SmartFreeTranslator:{translateTexts:translate}}));

it.each([2500,2501,5000,5001])("reports the actual provider and boundary at %i",async size=>{
  const response = await POST(new Request("http://localhost/",{method:"POST",body:JSON.stringify({
    sourceLang:"en",targetLang:"vi",text:"x".repeat(size),mode:"ai",
  })}));
  expect(response.status).toBe(size>5000 ? 400 : 200);
  if(response.ok) expect(await response.json()).toMatchObject(size>2500
    ? {mode:"fast",provider:"nmt",reason:"AI_LENGTH_LIMIT"}
    : {mode:"ai",provider:"ollama:fixture",reason:null});
});

it("distinguishes equal-size audio after an unchanged introduction",()=>{
  const prefix = "a".repeat(501);
  expect(audioTextKey(prefix+"x")).not.toBe(audioTextKey(prefix+"y"));
});

it("reads originals without caching before migration, propagates unrelated database errors",async()=>{
  tx.$queryRaw.mockRejectedValueOnce({code:"P2010",meta:{code:"208"}})
    .mockResolvedValueOnce([{id:"ch",contentOriginal:"Original",contentTranslated:null,contentRevision:0,glossaryRevision:0}]);
  const row=await getChapterText("ch");
  expect(row?.contentOriginal).toBe("Original");
  expect(await getCachedChapterTranslation(row!,"vi")).toBeNull();
  expect(await saveCachedChapterTranslation(row!,"vi","title","translated")).toBe("unversioned");
  tx.$queryRaw.mockRejectedValueOnce(new Error("DB offline"));
  await expect(getChapterText("ch")).rejects.toThrow("DB offline");
});

it.each([[1,2],[2,1]])("rejects obsolete source or glossary %i/%i before writing",async (contentRevision,glossaryRevision)=>{
  tx.$queryRaw.mockResolvedValue([{contentRevision:2,glossaryRevision:2}]);
  expect(await saveCachedChapterTranslation({id:"ch",contentRevision,glossaryRevision},"vi","V1","a".repeat(50),"nmt")).toBe("stale");
  expect(tx.$executeRaw).not.toHaveBeenCalled();
});
