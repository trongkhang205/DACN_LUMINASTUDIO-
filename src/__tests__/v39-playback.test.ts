import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  createPlaybackSession,
  isSessionCurrent,
  startPlaybackSession,
  stopPlaybackSession,
  switchChapterAndSeek,
  switchVoiceDuringPlayback,
} from "@/hooks/usePlaybackController";
import {
  createHistoryState,
  pushHistorySnapshot,
  redoHistorySnapshot,
  undoHistorySnapshot,
} from "@/hooks/useCanvasHistory";
import { reconcileSelectedCastIds } from "@/hooks/useCastSelection";

describe("V39 Gói 07 · Playback Lifecycle, History & GlobalError", () => {
  it("invalidates stale playback tokens when switching voice during playback, seeking after chapter change, or stopping", () => {
    const s0 = createPlaybackSession("ch-1", "kokoro_female_1");
    const s1 = startPlaybackSession(s0);
    expect(isSessionCurrent(s1, s1.sessionId)).toBe(true);

    // Đổi giọng khi đang phát -> tăng sessionId để hủy request/audio cũ, giữ nguyên vị trí và trạng thái phát
    const s2 = switchVoiceDuringPlayback({ ...s1, positionMs: 12_400 }, "kokoro_male_1");
    expect(s2.playing).toBe(true);
    expect(s2.voiceId).toBe("kokoro_male_1");
    expect(s2.positionMs).toBe(12_400);
    expect(isSessionCurrent(s2, s1.sessionId)).toBe(false);
    expect(isSessionCurrent(s2, s2.sessionId)).toBe(true);

    // Đổi chương + tua -> hủy phiên chương cũ, đặt đúng vị trí mới
    const s3 = switchChapterAndSeek(s2, "ch-2", 4_500);
    expect(s3.chapterId).toBe("ch-2");
    expect(s3.positionMs).toBe(4_500);
    expect(isSessionCurrent(s3, s2.sessionId)).toBe(false);

    // Đóng/dừng trình phát -> không còn phiên nào được phép phát âm thanh
    const s4 = stopPlaybackSession(s3);
    expect(s4.playing).toBe(false);
    expect(isSessionCurrent(s4, s3.sessionId)).toBe(false);
    expect(isSessionCurrent(s4, s4.sessionId)).toBe(false);
  });

  it("handles canvas undo/redo history cleanly and drops redo stack on new edit", () => {
    let h = createHistoryState(["b1"]);
    h = pushHistorySnapshot(h, ["b1", "b2"]);
    h = pushHistorySnapshot(h, ["b1", "b2", "b3"]);
    expect(h.present).toEqual(["b1", "b2", "b3"]);

    h = undoHistorySnapshot(h);
    expect(h.present).toEqual(["b1", "b2"]);
    h = redoHistorySnapshot(h);
    expect(h.present).toEqual(["b1", "b2", "b3"]);

    h = undoHistorySnapshot(h);
    h = pushHistorySnapshot(h, ["b1", "b2-edited"]);
    expect(h.future).toEqual([]);
    expect(h.present).toEqual(["b1", "b2-edited"]);
  });

  it("keeps cast selection strictly scoped to valid project characters", () => {
    expect(reconcileSelectedCastIds(["c1", "c2", "c1", "other-proj"], ["c1", "c2"])).toEqual(["c1", "c2"]);
  });

  it("uses Next.js Link instead of raw <a> in GlobalError for navigating home", () => {
    const src = fs.readFileSync(path.resolve("src/app/global-error.tsx"), "utf8");
    expect(src).toContain('import Link from "next/link"');
    expect(src).toContain('<Link');
    expect(src).not.toMatch(/<a\s+href="\/"/);
  });
});
