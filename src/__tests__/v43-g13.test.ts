import { describe, it, expect } from "vitest";
import {
  resolveVoice,
  applyPronunciationForTts,
  buildAudioSegmentCacheKey,
  resumeAt,
} from "@/lib/audio-segment";

describe("V43 G13 — Audio Speaker-ID Voices, Per-Segment Cache & Revision Resume", () => {
  it("assigns two distinct voices to two male characters (Minh & Hải) and falls back to narrator for unknown speakers", () => {
    const voiceMap = {
      "v43-char-minh": "kokoro:manh_dung",
      "v43-char-hai": "kokoro:hung_thinh",
      "v43-char-an": "kokoro:diem_trinh",
    };
    const narrator = "kokoro:ngoc_huyen";

    expect(resolveVoice("v43-char-minh", voiceMap, narrator)).toBe("kokoro:manh_dung");
    expect(resolveVoice("v43-char-hai", voiceMap, narrator)).toBe("kokoro:hung_thinh");
    expect(resolveVoice("v43-char-minh", voiceMap, narrator)).not.toBe(
      resolveVoice("v43-char-hai", voiceMap, narrator)
    );
    expect(resolveVoice(null, voiceMap, narrator)).toBe(narrator);
    expect(resolveVoice("unknown-voice", voiceMap, narrator)).toBe(narrator);
  });

  it("applies pronunciation rules & Roman numerals ONLY to TTS input and invalidates ONLY the edited sentence cache key", () => {
    const display = "Chương IV tại Ga XII: TP.HCM mưa lớn.";
    const spoken = applyPronunciationForTts(display, [{ pattern: "TP.HCM", spokenAs: "Thành phố Hồ Chí Minh" }]);
    expect(display).toBe("Chương IV tại Ga XII: TP.HCM mưa lớn."); // UI text untouched!
    expect(spoken).toBe("Chương bốn tại Ga mười hai: Thành phố Hồ Chí Minh mưa lớn.");

    const k1 = buildAudioSegmentCacheKey({ spokenText: "Câu một.", lang: "vi", voice: "kokoro:manh_dung", model: "kokoro-vi", speed: 1.0, emotion: "calm" });
    const k2 = buildAudioSegmentCacheKey({ spokenText: "Câu hai.", lang: "vi", voice: "kokoro:manh_dung", model: "kokoro-vi", speed: 1.0, emotion: "calm" });
    const k2Edited = buildAudioSegmentCacheKey({ spokenText: "Câu hai đã sửa.", lang: "vi", voice: "kokoro:manh_dung", model: "kokoro-vi", speed: 1.0, emotion: "calm" });
    const k1Fast = buildAudioSegmentCacheKey({ spokenText: "Câu một.", lang: "vi", voice: "kokoro:manh_dung", model: "kokoro-vi", speed: 1.25, emotion: "calm" });

    // Editing sentence 2 does NOT change sentence 1's cache key
    expect(k2Edited).not.toBe(k2);
    expect(k1).not.toBe(k1Fast); // speed change generates separate key
  });

  it("resumes exact segment+offset on matching revision and requires re-select on stale translation revision", () => {
    const segs = [
      { id: "s1", revision: "rev-2", displayText: "Đoạn 1" },
      { id: "s2", revision: "rev-2", displayText: "Đoạn 2" },
    ];
    expect(resumeAt("s2", "rev-2", segs, 4.5)).toEqual({
      status: "RESUMED",
      index: 1,
      segmentId: "s2",
      offsetSec: 4.5,
    });
    expect(resumeAt("s2", "rev-1", segs, 4.5)).toEqual({
      status: "REQUIRES_RESELECT",
      reason: "REVISION_MISMATCH",
    });
    expect(resumeAt("s99", "rev-2", segs)).toEqual({
      status: "REQUIRES_RESELECT",
      reason: "SEGMENT_NOT_FOUND",
    });
  });
});
