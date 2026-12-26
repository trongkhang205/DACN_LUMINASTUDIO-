import type { BatchPageInput, BatchPageOutput } from "@/lib/manga-scan-batch-core";

export type ReaderMangaPage = {
  status: BatchPageOutput["status"];
  url: string | null;
  bubbles: BatchPageOutput["bubbles"];
  failedBubbleIds: string[];
  context: string;
  interruption?: "timeout" | "offline" | "limited" | "service";
};

type Scan = {
  storyId: string;
  chapterId: string;
  pages: BatchPageInput[];
  targetLang: string;
  textStyle: object;
  prevContext: string;
};

// The server verifies source bytes, style and OCR revisions on every request.
// Never revive reader URLs from a prior scan, even if the chapter URL is identical.
export async function scanReaderPages(
  input: Scan,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<Record<number,ReaderMangaPage> | null> {
  if (signal.aborted) return null;
  let results: BatchPageOutput[] = [];
  let interruption: ReaderMangaPage["interruption"];
  const deadline=AbortSignal.timeout(110_000);
  try {
    const response = await request("/api/manga/translate/scan-batch", {
      method:"POST", headers:{"Content-Type":"application/json"}, cache:"no-store",
      signal:AbortSignal.any([signal,deadline]),
      body:JSON.stringify({...input,sourceLang:"auto",qualityMode:"fast",forceRefresh:false}),
    });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data?.results)) results = data.results;
      else interruption="service";
    } else interruption=response.status===429 ? "limited" : "service";
  } catch {
    interruption=deadline.aborted ? "timeout" : "offline";
  }
  if (signal.aborted) return null;

  const output: Record<number,ReaderMangaPage> = {};
  for (const {pageIdx,imageUrl} of input.pages) {
    const matches = results.filter(result => result?.pageIdx === pageIdx);
    const item = matches.length === 1 ? matches[0] : undefined;
    const failedBubbleIds = Array.isArray(item?.failedBubbleIds) ? item.failedBubbleIds : [];
    const complete = item?.status === "COMPLETE" && typeof item.finalUrl === "string" &&
      item.finalUrl.trim() && !failedBubbleIds.length;
    const silent = item?.status === "NO_DIALOGUE" && !failedBubbleIds.length;
    output[pageIdx] = {
      status: complete ? "COMPLETE" : silent ? "NO_DIALOGUE" : item?.status === "STALE" ? "STALE"
        : item?.status === "PARTIAL" || failedBubbleIds.length ? "PARTIAL" : "FAILED",
      url: complete ? item.finalUrl : silent ? imageUrl : null,
      bubbles: complete && Array.isArray(item.bubbles) ? item.bubbles : [],
      failedBubbleIds,
      context: input.prevContext,
      ...(interruption ? {interruption} : {}),
    };
  }
  return output;
}
