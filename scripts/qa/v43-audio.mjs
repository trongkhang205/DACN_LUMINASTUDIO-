/**
 * V43 G05 Audio Playback & Voice Assignment Comparator
 * - comparePlayback(expectedIds, playedIds)
 * - Supports either plain ID strings or rich segment objects { id, voice?, revision?, userSeek? }.
 * - Returns { missing, duplicates, inversions, wrongVoice, stale }.
 */

function toEntry(item) {
  if (typeof item === "string") {
    return { id: item, voice: null, revision: null, userSeek: false };
  }
  return {
    id: String(item?.id ?? ""),
    voice: item?.voice ?? null,
    revision: item?.revision ?? null,
    userSeek: Boolean(item?.userSeek),
  };
}

export function comparePlayback(expectedIds, playedIds) {
  if (!Array.isArray(expectedIds) || !Array.isArray(playedIds)) {
    throw new Error("comparePlayback requires arrays");
  }

  const expEntries = expectedIds.map(toEntry);
  const playEntries = playedIds.map(toEntry);

  const expIndexById = new Map();
  const expById = new Map();
  expEntries.forEach((e, idx) => {
    expIndexById.set(e.id, idx);
    expById.set(e.id, e);
  });

  const seenCount = new Map();
  const duplicates = [];
  const inversions = [];
  const wrongVoice = [];
  const stale = [];

  let lastExpIdx = -1;

  for (const p of playEntries) {
    const exp = expById.get(p.id);
    if (!exp) {
      // Played a segment ID that doesn't belong to the active expected revision/playlist
      stale.push(p.id);
      continue;
    }

    if (exp.revision !== null && p.revision !== null && String(p.revision) !== String(exp.revision)) {
      stale.push(p.id);
      continue;
    }

    const prevCount = seenCount.get(p.id) ?? 0;
    seenCount.set(p.id, prevCount + 1);
    if (prevCount >= 1 && !p.userSeek) {
      duplicates.push(p.id);
    }

    if (exp.voice !== null && p.voice !== null && p.voice !== exp.voice) {
      wrongVoice.push({ id: p.id, expectedVoice: exp.voice, observedVoice: p.voice });
    }

    const curIdx = expIndexById.get(p.id);
    if (!p.userSeek) {
      if (curIdx < lastExpIdx) {
        inversions.push({ id: p.id, expectedIndex: curIdx, previousIndex: lastExpIdx });
      }
      lastExpIdx = curIdx;
    } else {
      // Intentional user seek resets playback cursor without flagging inversion
      lastExpIdx = curIdx;
    }
  }

  const missing = [];
  for (const e of expEntries) {
    if (!seenCount.has(e.id)) {
      missing.push(e.id);
    }
  }

  return {
    expectedCount: expEntries.length,
    playedCount: playEntries.length,
    missing,
    duplicates,
    inversions,
    wrongVoice,
    stale,
    clean:
      missing.length === 0 &&
      duplicates.length === 0 &&
      inversions.length === 0 &&
      wrongVoice.length === 0 &&
      stale.length === 0,
  };
}
