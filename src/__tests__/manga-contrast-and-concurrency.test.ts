import { describe, it, expect } from "vitest";
import {
  computeAutoFitDomFontSize,
  computeBgLuminance,
  resolveBubbleVisualStyle,
} from "@/lib/studio/bubble-contrast";
import { acquireUserSlot, getActiveUserSlotCount } from "@/lib/concurrency-guard";

describe("V27 Manga Color Contrast, WYSIWYG Auto-Fit & Fair Multi-User Guard", () => {
  it("auto-switches dark-background manga bubbles to crisp white text + dark outline", () => {
    expect(computeBgLuminance([15, 18, 24])).toBeLessThan(30);

    // Mô phỏng dữ liệu cache cũ bị gán cứng textColor="#14141A" trên nền manga màu tối
    const darkVisual = resolveBubbleVisualStyle(
      {
        bgColor: [18, 20, 28],
        inBubble: false,
        textColor: "#14141A",
        backgroundColor: "transparent",
      },
      true
    );
    expect(darkVisual.isDarkBg).toBe(true);
    expect(darkVisual.textColor).toBe("#fcfcff");
    expect(darkVisual.strokeColor).toBe("#0f172a");
    expect(darkVisual.needsTextStroke).toBe(true);

    // Chữ nổi ngoài bóng thoại trên nền màu sáng -> chữ đen + viền trắng nổi rõ
    const lightFloating = resolveBubbleVisualStyle(
      {
        bgColor: [215, 225, 235],
        inBubble: false,
        textColor: "#14141A",
        backgroundColor: "transparent",
      },
      true
    );
    expect(lightFloating.isDarkBg).toBe(false);
    expect(lightFloating.textColor).toBe("#14141A");
    expect(lightFloating.strokeColor).toBe("#ffffff");
    expect(lightFloating.needsTextStroke).toBe(true);

    // Bóng thoại trắng đục chuẩn (truyện tranh Studio) -> không vẽ viền chữ thừa
    const opaqueOval = resolveBubbleVisualStyle(
      {
        shape: "oval",
        backgroundColor: "#ffffff",
        bgOpacity: 0.96,
        textColor: "#0f172a",
        inBubble: true,
      },
      true
    );
    expect(opaqueOval.hasOpaqueBackdrop).toBe(true);
    expect(opaqueOval.needsTextStroke).toBe(false);
  });

  it("auto-fits long English/Vietnamese sentences inside narrow boxes without clipping top/bottom lines", () => {
    const longText = "IS THERE REALLY ANY WAY FOR THEM TO EXIST HERE?";
    const fitted = computeAutoFitDomFontSize(longText, 120, 68, 22, true);
    expect(fitted).toBeLessThanOrEqual(13);
    expect(fitted).toBeGreaterThanOrEqual(7.5);

    const shortText = "THE ANSWER";
    const fittedShort = computeAutoFitDomFontSize(shortText, 140, 68, 20, true);
    expect(fittedShort).toBeGreaterThan(fitted);
  });

  it("enforces fair per-user concurrency slots without blocking other users", () => {
    const u1a = acquireUserSlot("test-gpu", "user-A", 1, 60_000);
    expect(u1a.allowed).toBe(true);
    expect(getActiveUserSlotCount("test-gpu", "user-A")).toBe(1);

    // User A cố mở tab 2 chạy song song -> bị chặn lịch sự
    const u1b = acquireUserSlot("test-gpu", "user-A", 1, 60_000);
    expect(u1b.allowed).toBe(false);

    // User B vẫn được cấp slot bình thường
    const u2 = acquireUserSlot("test-gpu", "user-B", 1, 60_000);
    expect(u2.allowed).toBe(true);

    u1a.release();
    expect(getActiveUserSlotCount("test-gpu", "user-A")).toBe(0);

    const u1c = acquireUserSlot("test-gpu", "user-A", 1, 60_000);
    expect(u1c.allowed).toBe(true);

    u1c.release();
    u2.release();
  });
});
