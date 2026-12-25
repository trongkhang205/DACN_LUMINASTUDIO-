import { describe, it, expect } from "vitest";
import { comparePlayback } from "../../scripts/qa/v43-audio.mjs";
import { splitEmotionAwareChunks } from "@/lib/audio-emotion";

describe("V43 G05 — comparePlayback & real audio-emotion multi-voice audit", () => {
  it("detects missing, unintended duplicates, order inversions, wrongVoice, and stale revisions while allowing intentional user seeks", () => {
    const expected = [
      { id: "c1-s1", voice: "kokoro:ngoc_huyen", revision: "rev-2" }, // Narrator
      { id: "c1-s2", voice: "kokoro:manh_dung", revision: "rev-2" },  // Minh (male 1)
      { id: "c1-s3", voice: "kokoro:hung_thinh", revision: "rev-2" }, // Hải (male 2)
      { id: "c1-s4", voice: "kokoro:diem_trinh", revision: "rev-2" }, // An (female)
    ];

    const played = [
      { id: "c1-s1", voice: "kokoro:ngoc_huyen", revision: "rev-2" },
      { id: "c1-s3", voice: "kokoro:manh_dung", revision: "rev-2" }, // wrong voice (Hải got Minh's voice)
      { id: "c1-s2", voice: "kokoro:manh_dung", revision: "rev-2" }, // inversion (s2 after s3)
      { id: "c1-s2", voice: "kokoro:manh_dung", revision: "rev-2" }, // unintended duplicate
      { id: "c1-s1", voice: "kokoro:ngoc_huyen", revision: "rev-1" }, // stale translation audio!
      // c1-s4 missing!
    ];

    const res = comparePlayback(expected, played);
    expect(res.missing).toEqual(["c1-s4"]);
    expect(res.duplicates).toEqual(["c1-s2"]);
    expect(res.inversions).toHaveLength(1);
    expect(res.wrongVoice).toHaveLength(1);
    expect(res.wrongVoice[0].id).toBe("c1-s3");
    expect(res.stale).toEqual(["c1-s1"]);
    expect(res.clean).toBe(false);

    // Clean playback with intentional user seek replay should pass cleanly
    const cleanPlayed = [
      { id: "c1-s1", voice: "kokoro:ngoc_huyen", revision: "rev-2" },
      { id: "c1-s2", voice: "kokoro:manh_dung", revision: "rev-2" },
      { id: "c1-s1", voice: "kokoro:ngoc_huyen", revision: "rev-2", userSeek: true },
      { id: "c1-s2", voice: "kokoro:manh_dung", revision: "rev-2", userSeek: true },
      { id: "c1-s3", voice: "kokoro:hung_thinh", revision: "rev-2" },
      { id: "c1-s4", voice: "kokoro:diem_trinh", revision: "rev-2" },
    ];
    expect(comparePlayback(expected, cleanPlayed).clean).toBe(true);
  });

  it("reproduces G05 real finding: splitEmotionAwareChunks flips second male speaker to female in 2-male dialogue", () => {
    const twoMaleDialogue = [
      'Minh nhíu mày nói với trực ga Hải: "Chuyến tàu 00:17 đã rời ga rồi."',
      '"Không thể nào, cầu sắt phía trước đã gãy!"',
    ].join("\n");
    const chunks = splitEmotionAwareChunks(twoMaleDialogue, 1.0, "auto", true);
    const dialogueRoles = chunks.filter((c) => c.speakerRole && c.speakerRole !== "narrator").map((c) => c.speakerRole);
    // Audit proof: current binary male/female alternating heuristic assigns ["male", "female"] to two male speakers!
    expect(dialogueRoles).toEqual(["male", "female"]);
  });
});
