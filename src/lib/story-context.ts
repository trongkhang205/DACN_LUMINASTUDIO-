/**
 * V43 G11 — Story-Scoped Translation Memory & Cross-Chapter Context Builder
 * - buildContext(storyId, chapterId, segmentIds, languagePair, sources)
 *   Returns { storyId, chapterId, languagePair, terms, aliases, relationships, priorSummary, revision }.
 * - Strict rules:
 *   1. Story-isolated: identical character names in different stories NEVER bleed across storyId.
 *   2. Chronology-safe: NEVER leaks facts, relationships, or summaries from future chapters (> currentChapterNumber).
 *   3. Approved story terms take precedence over unapproved machine suggestions.
 *   4. Personal memory (V41) is opt-in per user & NEVER leaks across accounts or applies globally unless opted in.
 *   5. Bounded by model token/char budget so prompts never overflow context limits.
 */

export interface GlossaryEntry {
  storyId: string;
  sourceTerm: string;
  targetTerm: string;
  pronounRule?: string | null;
  approved?: boolean;
  effectiveFromChapter?: number;
}

export interface AliasEntry {
  storyId: string;
  characterId: string;
  canonicalName: string;
  alias: string;
  effectiveFromChapter?: number;
}

export interface RelationshipEntry {
  storyId: string;
  fromCharacterId: string;
  toCharacterId: string;
  pronounRule: string;
  effectiveFromChapter: number;
  note?: string;
}

export interface ChapterSummaryEntry {
  storyId: string;
  chapterId: string;
  chapterNumber: number;
  summary: string;
  isFlashback?: boolean;
}

export interface PersonalTermEntry {
  ownerUserId: string;
  sourceTerm: string;
  targetTerm: string;
}

export interface StoryContextSources {
  currentChapterNumber: number;
  isFlashbackScene?: boolean;
  flashbackTimeChapter?: number;
  revision: {
    contentRevision: number;
    glossaryRevision: number;
    editRevision: number;
  };
  glossary?: readonly GlossaryEntry[];
  aliases?: readonly AliasEntry[];
  relationships?: readonly RelationshipEntry[];
  chapterSummaries?: readonly ChapterSummaryEntry[];
  personalMemory?: {
    enabled: boolean;
    requesterUserId: string;
    entries: readonly PersonalTermEntry[];
  };
  maxContextChars?: number;
}

export interface BuiltStoryContext {
  storyId: string;
  chapterId: string;
  segmentIds: string[];
  languagePair: string;
  terms: Array<{ sourceTerm: string; targetTerm: string; pronounRule?: string | null; source: "story_approved" | "story_machine" | "personal_optin" }>;
  aliases: Array<{ characterId: string; canonicalName: string; alias: string }>;
  relationships: Array<{ fromCharacterId: string; toCharacterId: string; pronounRule: string; effectiveFromChapter: number; note?: string }>;
  priorSummary: string;
  revision: {
    sourceId: string;
    contentRevision: number;
    glossaryRevision: number;
    editRevision: number;
  };
}

export function buildContext(
  storyId: string,
  chapterId: string,
  segmentIds: readonly string[],
  languagePair: string,
  sources: StoryContextSources
): BuiltStoryContext {
  const effectiveChapter =
    sources.isFlashbackScene && typeof sources.flashbackTimeChapter === "number"
      ? Math.min(sources.currentChapterNumber, sources.flashbackTimeChapter)
      : sources.currentChapterNumber;

  // 1. Glossary terms scoped strictly to storyId & <= effectiveChapter; approved overrides machine suggestions
  const termMap = new Map<
    string,
    { sourceTerm: string; targetTerm: string; pronounRule?: string | null; source: "story_approved" | "story_machine" | "personal_optin" }
  >();

  const storyTerms = (sources.glossary ?? []).filter(
    (g) => g.storyId === storyId && (g.effectiveFromChapter ?? 1) <= effectiveChapter
  );
  // Insert machine suggestions first, then overwrite with approved terms so approved always wins
  for (const g of storyTerms.filter((x) => x.approved === false)) {
    termMap.set(g.sourceTerm.trim().toLowerCase(), {
      sourceTerm: g.sourceTerm.trim(),
      targetTerm: g.targetTerm.trim(),
      pronounRule: g.pronounRule ?? null,
      source: "story_machine",
    });
  }
  for (const g of storyTerms.filter((x) => x.approved !== false)) {
    termMap.set(g.sourceTerm.trim().toLowerCase(), {
      sourceTerm: g.sourceTerm.trim(),
      targetTerm: g.targetTerm.trim(),
      pronounRule: g.pronounRule ?? null,
      source: "story_approved",
    });
  }

  // Personal memory strictly opt-in AND strictly filtered to requesterUserId, never overriding approved story terms
  if (sources.personalMemory?.enabled && sources.personalMemory.requesterUserId) {
    for (const p of sources.personalMemory.entries) {
      if (p.ownerUserId !== sources.personalMemory.requesterUserId) continue;
      const key = p.sourceTerm.trim().toLowerCase();
      if (!key || termMap.has(key)) continue;
      termMap.set(key, {
        sourceTerm: p.sourceTerm.trim(),
        targetTerm: p.targetTerm.trim(),
        pronounRule: null,
        source: "personal_optin",
      });
    }
  }

  // 2. Story-isolated aliases up to effectiveChapter
  const aliases = (sources.aliases ?? [])
    .filter((a) => a.storyId === storyId && (a.effectiveFromChapter ?? 1) <= effectiveChapter)
    .map(({ characterId, canonicalName, alias }) => ({ characterId, canonicalName, alias }));

  // 3. Relationships: pick the LATEST change effective at <= effectiveChapter per (from, to) pair (NO future spoilers!)
  const latestRel = new Map<string, RelationshipEntry>();
  for (const r of sources.relationships ?? []) {
    if (r.storyId !== storyId) continue;
    if (r.effectiveFromChapter > effectiveChapter) continue;
    const key = `${r.fromCharacterId}->${r.toCharacterId}`;
    const prev = latestRel.get(key);
    if (!prev || r.effectiveFromChapter >= prev.effectiveFromChapter) {
      latestRel.set(key, r);
    }
  }
  const relationships = [...latestRel.values()]
    .sort((a, b) => a.effectiveFromChapter - b.effectiveFromChapter)
    .map(({ fromCharacterId, toCharacterId, pronounRule, effectiveFromChapter, note }) => ({
      fromCharacterId,
      toCharacterId,
      pronounRule,
      effectiveFromChapter,
      note,
    }));

  // 4. Prior summary strictly from chapters < currentChapterNumber (never future chapters!)
  const maxChars = Math.max(200, sources.maxContextChars ?? 1800);
  const priorChapters = (sources.chapterSummaries ?? [])
    .filter((c) => c.storyId === storyId && c.chapterNumber < sources.currentChapterNumber)
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  const summaryLines: string[] = [];
  let charBudget = maxChars;
  // Walk backwards from most recent prior chapter so recency survives budget truncation
  for (let i = priorChapters.length - 1; i >= 0; i--) {
    const line = `Ch.${priorChapters[i].chapterNumber}: ${priorChapters[i].summary.trim()}`;
    if (line.length + 1 > charBudget) continue;
    summaryLines.unshift(line);
    charBudget -= line.length + 1;
  }

  return {
    storyId,
    chapterId,
    segmentIds: [...segmentIds],
    languagePair,
    terms: [...termMap.values()],
    aliases,
    relationships,
    priorSummary: summaryLines.join("\n"),
    revision: {
      sourceId: chapterId,
      contentRevision: sources.revision.contentRevision,
      glossaryRevision: sources.revision.glossaryRevision,
      editRevision: sources.revision.editRevision,
    },
  };
}
