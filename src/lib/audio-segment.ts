/**
 * V43 G13 — Speaker-ID Voice Resolution, Pronunciation-Safe TTS Cache Keys & Revision-Guarded Resume
 * - resolveVoice(speakerId, voiceMap, defaultVoice): maps distinct speakers (including 2+ male speakers)
 *   to their approved story voices without alternating-gender flipping; unknown speakers safely use defaultVoice.
 * - applyPronunciationForTts(displayText, rules): transforms ONLY TTS input (Roman numerals, abbreviations, proper nouns)
 *   while leaving displayText 100% untouched.
 * - buildAudioSegmentCacheKey(opts): keys cache strictly by spoken text, lang, voice, model, speed, emotion & pronunciation hash
 *   so editing 1 sentence invalidates ONLY that sentence.
 * - resumeAt(segmentId, revision, segments): resumes at exact segment+offset or prompts re-selection when revision changed.
 */
import { createHash } from "node:crypto";

export interface PronunciationRule {
  pattern: string;
  spokenAs: string;
}

export interface AudioSegmentDescriptor {
  id: string;
  revision: string;
  displayText: string;
  speakerId?: string | null;
}

export function resolveVoice(
  speakerId: string | null | undefined,
  voiceMap: Readonly<Record<string, string>>,
  defaultVoice: string
): string {
  const key = typeof speakerId === "string" ? speakerId.trim() : "";
  if (key && Object.prototype.hasOwnProperty.call(voiceMap, key)) {
    const assigned = String(voiceMap[key] ?? "").trim();
    if (assigned) return assigned;
  }
  return defaultVoice;
}

const ROMAN_MAP: Readonly<Record<string, string>> = {
  II: "hai",
  III: "ba",
  IV: "bốn",
  V: "năm",
  VI: "sáu",
  VII: "bảy",
  VIII: "tám",
  IX: "chín",
  X: "mười",
  XI: "mười một",
  XII: "mười hai",
};

/**
 * Applies pronunciation rules and Vietnamese reading normalization ONLY to TTS input.
 * Caller retains original displayText for UI karaoke highlighting.
 */
export function applyPronunciationForTts(
  displayText: string,
  rules: readonly PronunciationRule[] = []
): string {
  let spoken = String(displayText ?? "");
  for (const r of rules) {
    if (!r.pattern?.trim()) continue;
    spoken = spoken.replaceAll(r.pattern, r.spokenAs);
  }
  // Normalize standalone Roman numerals preceded by common Vietnamese nouns (Chương IV, Cổng XII, Số IX)
  spoken = spoken.replace(
    /\b(Chương|Phần|Tập|Số|Cổng|Ga|Hồi)\s+(XII|XI|IX|VIII|VII|VI|IV|III|II|V|X)\b/g,
    (_, prefix: string, roman: string) => `${prefix} ${ROMAN_MAP[roman] ?? roman}`
  );
  return spoken.trim();
}

export function buildAudioSegmentCacheKey(params: {
  spokenText: string;
  lang: string;
  voice: string;
  model: string;
  speed: number;
  emotion: string;
  pronunciationRulesHash?: string;
}): string {
  const payload = JSON.stringify([
    params.spokenText.trim(),
    params.lang.trim().toLowerCase(),
    params.voice.trim(),
    params.model.trim(),
    Number(params.speed).toFixed(2),
    params.emotion.trim().toLowerCase(),
    params.pronunciationRulesHash ?? "",
  ]);
  return createHash("sha256").update(payload).digest("hex");
}

export type ResumeResult =
  | { status: "RESUMED"; index: number; segmentId: string; offsetSec: number }
  | { status: "REQUIRES_RESELECT"; reason: "REVISION_MISMATCH" | "SEGMENT_NOT_FOUND" };

export function resumeAt(
  segmentId: string,
  revision: string,
  segments: readonly AudioSegmentDescriptor[],
  offsetSec = 0
): ResumeResult {
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx === -1) {
    return { status: "REQUIRES_RESELECT", reason: "SEGMENT_NOT_FOUND" };
  }
  if (String(segments[idx].revision) !== String(revision)) {
    return { status: "REQUIRES_RESELECT", reason: "REVISION_MISMATCH" };
  }
  return {
    status: "RESUMED",
    index: idx,
    segmentId,
    offsetSec: Math.max(0, Number.isFinite(offsetSec) ? offsetSec : 0),
  };
}
