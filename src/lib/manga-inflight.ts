export interface InFlightPageResult {
  status: "COMPLETE" | "NO_DIALOGUE" | "PARTIAL" | "FAILED" | "STALE";
  failedBubbleIds?: string[];
  message?: string;
  finalUrl: string | null;
  inpaintedUrl: string | null;
  bubbles: any[];
  skippedReason?: string | null;
}

interface DeferredEntry {
  promise: Promise<InFlightPageResult | null>;
  resolve: (val: InFlightPageResult | null) => void;
  settled: boolean;
}

// Chia sẻ chung 1 Map trên globalThis giữa /scan-batch và /scan-page để khi nhiều người dùng cùng bấm dịch
// 1 trang/chap mới ở cùng 1 thời điểm -> chỉ chạy AI đúng 1 lần, các người dùng sau nhận chung kết quả!
const g = globalThis as typeof globalThis & {
  __luminaMangaInFlight?: Map<string, DeferredEntry>;
};
const inFlightMap = (g.__luminaMangaInFlight ??= new Map<string, DeferredEntry>());

export function getInFlightPage(key: string): Promise<InFlightPageResult | null> | null {
  const entry = inFlightMap.get(key);
  return entry ? entry.promise : null;
}

export function registerInFlightPage(key: string): {
  finish: (result: InFlightPageResult | null) => void;
} {
  let resolveFn!: (val: InFlightPageResult | null) => void;
  const promise = new Promise<InFlightPageResult | null>((res) => {
    resolveFn = res;
  });
  const entry: DeferredEntry = { promise, resolve: resolveFn, settled: false };
  inFlightMap.set(key, entry);

  // Three bounded inference attempts plus backoff and file I/O.
  const guardTimer = setTimeout(() => {
    if (!entry.settled) {
      entry.settled = true;
      if (inFlightMap.get(key) === entry) inFlightMap.delete(key);
      entry.resolve(null);
    }
  }, 320_000);
  if (typeof (guardTimer as any).unref === "function") {
    (guardTimer as any).unref();
  }

  return {
    finish: (result: InFlightPageResult | null) => {
      if (entry.settled) return;
      entry.settled = true;
      clearTimeout(guardTimer);
      if (inFlightMap.get(key) === entry) inFlightMap.delete(key);
      entry.resolve(result);
    },
  };
}
