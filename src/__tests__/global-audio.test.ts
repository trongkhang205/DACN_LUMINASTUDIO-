import { describe, it, expect } from "vitest";
import {
  resolveGlobalAudioPresentation,
  resolveActiveTrackOnChapterVisit,
  type GlobalAudioTrack,
} from "@/lib/global-audio-state";

const TRACK_A: GlobalAudioTrack = {
  chapterId: "chap-a",
  novelId: "novel-1",
  chapterUrl: "/read/novel-1/chap-a",
  title: "Chương 1: Khởi đầu",
  novelTitle: "Tinh Thần Kiếm Đạo",
  content: "Nội dung chương 1",
  language: "vi",
};

const TRACK_B: GlobalAudioTrack = {
  chapterId: "chap-b",
  novelId: "novel-2",
  chapterUrl: "/read/novel-2/chap-b",
  title: "Chương 5: Huyết chiến",
  novelTitle: "Yêu Thần",
  content: "Nội dung chương 5",
  language: "vi",
};

describe("Global Audio State Transitions (V20 Mini-Player)", () => {
  it("shows full dock when user is on the active chapter page", () => {
    expect(
      resolveGlobalAudioPresentation({
        activeTrack: TRACK_A,
        pathname: "/read/novel-1/chap-a",
        isPlaying: false,
        hasStartedSession: false,
      })
    ).toBe("full");
  });

  it("hides mini-player when leaving chapter if user never started listening", () => {
    expect(
      resolveGlobalAudioPresentation({
        activeTrack: TRACK_A,
        pathname: "/",
        isPlaying: false,
        hasStartedSession: false,
      })
    ).toBe("hidden");
  });

  it("switches to floating mini-player on Homepage / Ranking / Novel detail while playing or paused mid-session", () => {
    expect(
      resolveGlobalAudioPresentation({
        activeTrack: TRACK_A,
        pathname: "/",
        isPlaying: true,
        hasStartedSession: true,
      })
    ).toBe("mini");

    expect(
      resolveGlobalAudioPresentation({
        activeTrack: TRACK_A,
        pathname: "/ranking",
        isPlaying: false,
        hasStartedSession: true,
      })
    ).toBe("mini");
  });

  it("keeps Chapter A playing when peeking at Chapter B (Spotify-style), but switches if idle", () => {
    // Active session on A -> peeking at B keeps A
    expect(
      resolveActiveTrackOnChapterVisit({
        activeTrack: TRACK_A,
        incoming: TRACK_B,
        isPlaying: true,
        hasStartedSession: true,
      }).chapterId
    ).toBe("chap-a");

    // Idle on A -> opening B immediately binds Full Dock to B
    expect(
      resolveActiveTrackOnChapterVisit({
        activeTrack: TRACK_A,
        incoming: TRACK_B,
        isPlaying: false,
        hasStartedSession: false,
      }).chapterId
    ).toBe("chap-b");

    // Same chapter updated (e.g. translated to EN) -> updates active track in-place
    const translatedA = { ...TRACK_A, language: "en", content: "Chapter 1 English" };
    expect(
      resolveActiveTrackOnChapterVisit({
        activeTrack: TRACK_A,
        incoming: translatedA,
        isPlaying: true,
        hasStartedSession: true,
      }).language
    ).toBe("en");
  });
});
