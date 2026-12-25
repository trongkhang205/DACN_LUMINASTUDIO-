import { expect, it } from "vitest";
import { readingWindow, renderRange } from "@/lib/studio/production-timing";

it("limits speculation on reversal, low memory, and busy GPU", () => {
  expect(readingWindow(0)).toBe(1);
  expect(readingWindow(1)).toBe(2);
  expect(readingWindow(3)).toBe(3);
  expect(readingWindow(-2)).toBe(0);
  expect(readingWindow(3, 900)).toBe(0);
  expect(readingWindow(3, 1900)).toBe(1);
  expect(readingWindow(3, 4000, true)).toBe(0);
});

it("shows a range only for a sufficient sample of matching frames", () => {
  expect(renderRange([2000,3000],4)).toBeNull();
  expect(renderRange([1000,2000,3000],4)).toEqual([4,12]);
  expect(renderRange([1000,2000,3000],0)).toBeNull();
  expect(renderRange([0,NaN,1000,2000],2)).toBeNull();
});
