export type ShotSceneType =
  | "object_scenery"
  | "wide_scenery_vehicle"
  | "character_solo"
  | "character_prop"
  | "character_action_prop"
  | "two_person_dialogue"
  | "two_person_contact";

export type ShotInteraction = "none" | "holding_prop" | "inserting_prop" | "dialogue" | "hug" | "handshake" | "hold";

export interface ContinuityState {
  pageNumber: number;
  props: string[];
  injuries: string[];
  timeLabel?: string;
}

export interface ShotInput {
  sceneType: ShotSceneType;
  shotScale?: "close_up" | "medium" | "wide";
  visibleCharacterIds: string[];
  speakerCharacterId?: string | null;
  interaction?: ShotInteraction;
  basePromptEn: string;
  continuity?: ContinuityState;
}

export interface ShotDecision {
  sceneCategory: "landscape" | "object" | "character" | "two_person";
  referenceCharacterIds: string[];
  ipAdapterScale: number;
  allowRegionalSplit: boolean;
  directedPromptEn: string;
  continuityTags: string[];
  warnings: string[];
  requiresAuthorReview: boolean;
}

const CONTACT_INTERACTIONS = new Set<ShotInteraction>(["hug", "handshake", "hold"]);

export function planShot(input: ShotInput): ShotDecision {
  const visible = Array.from(
    new Set((input.visibleCharacterIds || []).map((s) => s.trim()).filter(Boolean))
  );
  const interaction: ShotInteraction = input.interaction ?? "none";
  const warnings: string[] = [];
  const continuityTags: string[] = [];

  if (input.continuity) {
    for (const inj of input.continuity.injuries || []) {
      if (inj.trim()) continuityTags.push(inj.trim());
    }
    for (const prop of input.continuity.props || []) {
      if (prop.trim()) continuityTags.push(prop.trim());
    }
    if (input.continuity.timeLabel) {
      continuityTags.push(`time:${input.continuity.timeLabel.trim()}`);
    }
  }

  // Rule 1: Pure scenery / object / vehicle or 0 visible characters -> NEVER attach character references!
  // Offscreen speakers (e.g. voice over radio or narration) MUST NOT inject a person into the frame.
  const isNonHumanScene =
    input.sceneType === "object_scenery" ||
    input.sceneType === "wide_scenery_vehicle" ||
    visible.length === 0;

  if (isNonHumanScene) {
    if (input.speakerCharacterId) {
      warnings.push("offscreen_speaker_excluded_from_visual_refs");
    }
    const cleaned = input.basePromptEn
      .replace(/\b(1girl|1boy|2people|solo|portrait)\b,?\s*/gi, "")
      .replace(/\s+,/g, ",")
      .trim();
    const directedPromptEn = `no humans, nobody, ${cleaned}`.replace(/,\s*,+/g, ", ");
    return {
      sceneCategory: input.sceneType === "object_scenery" ? "object" : "landscape",
      referenceCharacterIds: [],
      ipAdapterScale: 0,
      allowRegionalSplit: false,
      directedPromptEn,
      continuityTags,
      warnings,
      requiresAuthorReview: false,
    };
  }

  // Rule 2: Two-person contact (hug / handshake / hold) -> keep BOTH subjects, forbid "solo" and forbid left/right split!
  const isContactTwoPerson =
    input.sceneType === "two_person_contact" ||
    (visible.length >= 2 && CONTACT_INTERACTIONS.has(interaction));

  if (isContactTwoPerson) {
    const refs = visible.slice(0, 2);
    const requiresAuthorReview = refs.length < 2;
    if (requiresAuthorReview) {
      warnings.push("two_person_contact_missing_second_subject");
    }
    const cleaned = input.basePromptEn
      .replace(/\b(solo|standing far apart|separated left and right)\b,?\s*/gi, "")
      .trim();
    const directedPromptEn = `2people, close physical contact, distinct faces, ${cleaned}`
      .replace(/,\s*,+/g, ", ");
    return {
      sceneCategory: "two_person",
      referenceCharacterIds: refs,
      ipAdapterScale: refs.length >= 2 ? 0.36 : 0,
      allowRegionalSplit: false,
      directedPromptEn,
      continuityTags,
      warnings,
      requiresAuthorReview,
    };
  }

  // Rule 3: Two-person non-contact dialogue -> allow regional split
  if (visible.length >= 2) {
    return {
      sceneCategory: "two_person",
      referenceCharacterIds: visible.slice(0, 2),
      ipAdapterScale: 0.42,
      allowRegionalSplit: true,
      directedPromptEn: input.basePromptEn.trim(),
      continuityTags,
      warnings,
      requiresAuthorReview: false,
    };
  }

  // Rule 4: Single visible character (with optional prop/action)
  const scale = input.shotScale === "wide" ? 0.34 : 0.42;
  return {
    sceneCategory: "character",
    referenceCharacterIds: [visible[0]],
    ipAdapterScale: scale,
    allowRegionalSplit: false,
    directedPromptEn: input.basePromptEn.trim(),
    continuityTags,
    warnings,
    requiresAuthorReview: false,
  };
}
