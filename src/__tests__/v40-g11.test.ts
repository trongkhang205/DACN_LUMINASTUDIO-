import { describe, it, expect } from "vitest";
import {
  GUIDE_TOURS,
  GUIDE_TOUR_VERSION,
  buildTourStorageKey,
  shouldAutoShowTour,
  resolveTourStepPresentation,
  type GuideTourGoal,
} from "@/lib/guide/tours";
import { getGuideArticleBySlug, isAllowedGuideRoute } from "@/lib/guide/catalog";

describe("V40 G11 — Hướng dẫn tương tác lần đầu", () => {
  it("defines 5 short goal tours with stable IDs, valid fallback articles and sample-only safety", () => {
    const expectedGoals: GuideTourGoal[] = [
      "read_translate",
      "write_novel",
      "create_comic",
      "lock_characters",
      "publish_work",
    ];
    for (const goal of expectedGoals) {
      const tour = GUIDE_TOURS.find((t) => t.goal === goal);
      expect(tour, `Missing tour for goal ${goal}`).toBeDefined();
      expect(tour!.steps.length).toBeGreaterThanOrEqual(2);
      expect(tour!.steps.length).toBeLessThanOrEqual(4);
      expect(tour!.mutatesServerOrGpu).toBe(false);

      const seenIds = new Set<string>();
      for (const step of tour!.steps) {
        expect(step.id.length).toBeGreaterThan(3);
        expect(seenIds.has(step.id)).toBe(false);
        seenIds.add(step.id);
        expect(step.targetSelector.length).toBeGreaterThan(2);
        expect(getGuideArticleBySlug(step.fallbackArticleSlug)).toBeDefined();
        expect(isAllowedGuideRoute(step.returnPath)).toBe(true);
      }
    }
  });

  it("keys persistence by account + version + goal and never interrupts active jobs or repeats after dismissal", () => {
    const key1 = buildTourStorageKey("user-a", "create_comic");
    const key2 = buildTourStorageKey("user-b", "create_comic");
    expect(key1).not.toBe(key2);
    expect(key1).toContain(GUIDE_TOUR_VERSION);

    expect(shouldAutoShowTour({ dismissed: false, completed: false, isJobRunning: false })).toBe(true);
    expect(shouldAutoShowTour({ dismissed: true, completed: false, isJobRunning: false })).toBe(false);
    expect(shouldAutoShowTour({ dismissed: false, completed: true, isJobRunning: false })).toBe(false);
    expect(shouldAutoShowTour({ dismissed: false, completed: false, isJobRunning: true })).toBe(false);
  });

  it("falls back to text guide step when target selector is absent, role lacks permission or viewport is narrow", () => {
    const comicTour = GUIDE_TOURS.find((t) => t.goal === "create_comic")!;
    const step = comicTour.steps[0];

    const missingTarget = resolveTourStepPresentation({
      step,
      targetFound: false,
      userRole: "author",
      viewportWidth: 1280,
    });
    expect(missingTarget.mode).toBe("text_fallback");
    expect(missingTarget.fallbackHref).toBe(`/guide/${step.fallbackArticleSlug}`);

    const narrowScreen = resolveTourStepPresentation({
      step,
      targetFound: true,
      userRole: "author",
      viewportWidth: 360,
    });
    expect(narrowScreen.mode).toBe("text_fallback");

    const guestBlocked = resolveTourStepPresentation({
      step,
      targetFound: true,
      userRole: "guest",
      viewportWidth: 1280,
    });
    expect(guestBlocked.mode).toBe("text_fallback");

    const readyDesktop = resolveTourStepPresentation({
      step,
      targetFound: true,
      userRole: "author",
      viewportWidth: 1280,
    });
    expect(readyDesktop.mode).toBe("interactive");
  });
});
