import { describe, it, expect } from "vitest";
import { inspectPanel, applyPanelRevision, type RevisionRecord } from "@/lib/studio/panel-review";

describe("V42 G07 — Phát hiện lỗi và sửa đúng một khung", () => {
  it("rejectsLateOrForeignResult and preserves previous image for undo on approved revision", () => {
    const findings = inspectPanel({
      panelIndex: 0,
      imageUrl: "/api/uploads/p1.jpg",
      width: 768,
      height: 1024,
      sceneCategory: "two_person",
      facesDetected: 1,
      bubbles: [{ x: 5, y: 80, width: 90, height: 15 }],
    });
    expect(findings.some((f) => f.code === "TWO_PERSON_FACE_REVIEW")).toBe(true);

    const record: RevisionRecord = {
      projectId: "proj-1",
      ownerUserId: "author-1",
      pageId: "page-1",
      currentRevision: 2,
      panels: [{ panelIndex: 0, imageUrl: "/old.jpg" }],
      appliedRequestIds: [],
    };

    // Foreign user rejected
    expect(
      applyPanelRevision(record, {
        sessionUserId: "other-user",
        projectId: "proj-1",
        pageId: "page-1",
        panelIndex: 0,
        expectedRevision: 2,
        requestId: "req-1",
        candidateImageUrl: "/new.jpg",
        approved: true,
      }).status
    ).toBe(403);

    // Unapproved candidate rejected (keeps old image)
    expect(
      applyPanelRevision(record, {
        sessionUserId: "author-1",
        projectId: "proj-1",
        pageId: "page-1",
        panelIndex: 0,
        expectedRevision: 2,
        requestId: "req-2",
        candidateImageUrl: "/new.jpg",
        approved: false,
      }).status
    ).toBe(400);
    expect(record.panels[0].imageUrl).toBe("/old.jpg");

    // Stale revision rejected with 409
    expect(
      applyPanelRevision(record, {
        sessionUserId: "author-1",
        projectId: "proj-1",
        pageId: "page-1",
        panelIndex: 0,
        expectedRevision: 1,
        requestId: "req-3",
        candidateImageUrl: "/new.jpg",
        approved: true,
      }).status
    ).toBe(409);

    // Approved valid revision succeeds, saves previousImageUrl for undo, and is idempotent on replay
    const ok = applyPanelRevision(record, {
      sessionUserId: "author-1",
      projectId: "proj-1",
      pageId: "page-1",
      panelIndex: 0,
      expectedRevision: 2,
      requestId: "req-4",
      candidateImageUrl: "/new.jpg",
      approved: true,
    });
    expect(ok.status).toBe(200);
    expect(ok.newRevision).toBe(3);
    expect(ok.previousImageUrl).toBe("/old.jpg");
    expect(record.panels[0].previousImageUrl).toBe("/old.jpg");

    const replay = applyPanelRevision(record, {
      sessionUserId: "author-1",
      projectId: "proj-1",
      pageId: "page-1",
      panelIndex: 0,
      expectedRevision: 2,
      requestId: "req-4",
      candidateImageUrl: "/new.jpg",
      approved: true,
    });
    expect(replay.status).toBe(200);
    expect(replay.idempotentReplay).toBe(true);
    expect(record.currentRevision).toBe(3);
  });
});
