/**
 * V43 G14 — Character Continuity, Timeline State & Unique Prop Ownership Engine
 * - stateAt(characterId, eventId, timelineVersion, ledger)
 *   Returns { characterId, eventId, timelineVersion, appearanceVersion, outfitId, propIds, injuries, referenceIds, provenance }.
 * - Strict invariants:
 *   1. Separates narrative order (order in chapter) from chronological storyTime (so flashbacks NEVER inherit future injuries/props!).
 *   2. Rejects simultaneous dual ownership of a unique prop (e.g. brass ticket held by An AND Minh at the same storyTime).
 *   3. Tracks fixed identity traits separately from event-mutated state (outfit, injuries, held props).
 *   4. Changing an approved reference creates a new appearanceVersion and lists affected frame IDs without modifying approved frames.
 */

export interface CharacterProfile {
  id: string;
  canonicalName: string;
  aliases?: string[];
  fixedTraitsEn: string;
  appearanceVersion: number;
  defaultOutfitId: string;
  referenceIds: string[];
  approvedBy?: string;
}

export interface TimelineEvent {
  id: string;
  chapterNumber: number;
  narrativeOrder: number;
  storyTime: number; // chronological order (flashback has smaller storyTime than current chapter!)
  isFlashback?: boolean;
  sourceExcerpt?: string;
  inferred?: boolean;
  approvedBy?: string;
  mutations: Array<
    | { kind: "acquire_prop"; characterId: string; propId: string; unique?: boolean }
    | { kind: "transfer_prop"; fromCharacterId: string; toCharacterId: string; propId: string; unique?: boolean }
    | { kind: "add_injury"; characterId: string; injury: string }
    | { kind: "heal_injury"; characterId: string; injury: string }
    | { kind: "change_outfit"; characterId: string; outfitId: string }
    | { kind: "update_references"; characterId: string; referenceIds: string[]; appearanceVersion: number }
  >;
}

export interface CharacterTimelineLedger {
  timelineVersion: number;
  characters: Record<string, CharacterProfile>;
  events: TimelineEvent[];
}

export interface ResolvedCharacterState {
  characterId: string;
  eventId: string;
  timelineVersion: number;
  appearanceVersion: number;
  fixedTraitsEn: string;
  outfitId: string;
  propIds: string[];
  injuries: string[];
  referenceIds: string[];
  appliedEventIds: string[];
}

/**
 * Validates that no unique prop is held simultaneously by two different characters at any chronological point.
 */
export function assertUniquePropIntegrity(ledger: CharacterTimelineLedger): void {
  const ordered = [...ledger.events].sort((a, b) => a.storyTime - b.storyTime || a.narrativeOrder - b.narrativeOrder);
  const propOwner = new Map<string, string>();
  const uniqueProps = new Set<string>();

  for (const ev of ordered) {
    for (const m of ev.mutations) {
      if (m.kind === "acquire_prop") {
        if (m.unique) uniqueProps.add(m.propId);
        const cur = propOwner.get(m.propId);
        if (uniqueProps.has(m.propId) && cur && cur !== m.characterId) {
          throw new Error(
            `Unique prop "${m.propId}" cannot be owned simultaneously by "${cur}" and "${m.characterId}" at event "${ev.id}"`
          );
        }
        propOwner.set(m.propId, m.characterId);
      } else if (m.kind === "transfer_prop") {
        if (m.unique !== false) uniqueProps.add(m.propId);
        const cur = propOwner.get(m.propId);
        if (cur && cur !== m.fromCharacterId) {
          throw new Error(
            `Cannot transfer prop "${m.propId}" from "${m.fromCharacterId}" at "${ev.id}" — currently owned by "${cur}"`
          );
        }
        propOwner.set(m.propId, m.toCharacterId);
      }
    }
  }
}

export function stateAt(
  characterId: string,
  eventId: string,
  timelineVersion: number,
  ledger: CharacterTimelineLedger
): ResolvedCharacterState {
  if (ledger.timelineVersion !== timelineVersion) {
    throw new Error(`Timeline version mismatch: requested ${timelineVersion}, ledger has ${ledger.timelineVersion}`);
  }
  const profile = ledger.characters[characterId];
  if (!profile) {
    throw new Error(`Unknown characterId: ${characterId}`);
  }
  const targetEvent = ledger.events.find((e) => e.id === eventId);
  if (!targetEvent) {
    throw new Error(`Unknown eventId: ${eventId}`);
  }

  assertUniquePropIntegrity(ledger);

  // Replay ONLY events chronologically <= targetEvent (separates flashback storyTime from narrativeOrder,
  // and tie-breaks same-storyTime events strictly by narrativeOrder <= targetEvent.narrativeOrder!)
  const applicable = ledger.events
    .filter(
      (e) =>
        e.storyTime < targetEvent.storyTime ||
        (e.storyTime === targetEvent.storyTime && e.narrativeOrder <= targetEvent.narrativeOrder)
    )
    .sort((a, b) => a.storyTime - b.storyTime || a.narrativeOrder - b.narrativeOrder);

  let appearanceVersion = profile.appearanceVersion;
  let outfitId = profile.defaultOutfitId;
  let referenceIds = [...profile.referenceIds];
  const props = new Set<string>();
  const injuries = new Set<string>();
  const appliedEventIds: string[] = [];

  for (const ev of applicable) {
    let touched = false;
    for (const m of ev.mutations) {
      if (m.kind === "acquire_prop" && m.characterId === characterId) {
        props.add(m.propId);
        touched = true;
      } else if (m.kind === "transfer_prop") {
        if (m.fromCharacterId === characterId) {
          props.delete(m.propId);
          touched = true;
        }
        if (m.toCharacterId === characterId) {
          props.add(m.propId);
          touched = true;
        }
      } else if (m.kind === "add_injury" && m.characterId === characterId) {
        injuries.add(m.injury);
        touched = true;
      } else if (m.kind === "heal_injury" && m.characterId === characterId) {
        injuries.delete(m.injury);
        touched = true;
      } else if (m.kind === "change_outfit" && m.characterId === characterId) {
        outfitId = m.outfitId;
        touched = true;
      } else if (m.kind === "update_references" && m.characterId === characterId) {
        referenceIds = [...m.referenceIds];
        appearanceVersion = m.appearanceVersion;
        touched = true;
      }
    }
    if (touched) appliedEventIds.push(ev.id);
  }

  return {
    characterId,
    eventId,
    timelineVersion,
    appearanceVersion,
    fixedTraitsEn: profile.fixedTraitsEn,
    outfitId,
    propIds: [...props].sort(),
    injuries: [...injuries].sort(),
    referenceIds,
    appliedEventIds,
  };
}

/**
 * Computes which draft frame IDs are affected when a character's reference/appearance version changes,
 * preserving already-approved frames untouched.
 */
export function listAffectedFramesOnAppearanceChange(
  characterId: string,
  newAppearanceVersion: number,
  frames: readonly { id: string; visibleCharacterIds: string[]; appearanceVersions: Record<string, number>; approved?: boolean }[]
): { affectedDraftFrameIds: string[]; preservedApprovedFrameIds: string[] } {
  const affectedDraftFrameIds: string[] = [];
  const preservedApprovedFrameIds: string[] = [];
  for (const f of frames) {
    if (!f.visibleCharacterIds.includes(characterId)) continue;
    if (f.appearanceVersions[characterId] === newAppearanceVersion) continue;
    if (f.approved) {
      preservedApprovedFrameIds.push(f.id);
    } else {
      affectedDraftFrameIds.push(f.id);
    }
  }
  return { affectedDraftFrameIds, preservedApprovedFrameIds };
}
