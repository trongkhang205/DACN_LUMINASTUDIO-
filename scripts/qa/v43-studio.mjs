/**
 * V43 G06 Studio 50-Scene Benchmark & Frame Quality Scorer
 * - scoreFrames(ratings, attempts)
 *   Returns { identity, wardrobe, count, action, firstPass, accepted, totalAttempts,
 *             totalMs, msPerAccepted, observableCharacterTurns, missingOrOccludedTurns, status }
 * - Scores identity/wardrobe strictly on observable character turns; counts ALL attempt elapsedMs
 *   (including rejected/retried attempts) in msPerAccepted; returns null & UNACCEPTABLE when accepted === 0.
 */

export function scoreFrames(ratings, attempts) {
  if (!Array.isArray(ratings) || !Array.isArray(attempts)) {
    throw new Error("scoreFrames(ratings, attempts) requires arrays");
  }

  let observableCharacterTurns = 0;
  let missingOrOccludedTurns = 0;
  let identityOk = 0;
  let wardrobeOk = 0;
  let countOk = 0;
  let actionOk = 0;
  let accepted = 0;
  let firstPass = 0;

  for (const r of ratings) {
    if (r.countCorrect) countOk += 1;
    if (r.actionCorrect) actionOk += 1;
    if (r.accepted) {
      accepted += 1;
      if ((r.attemptsUsed ?? 1) === 1) firstPass += 1;
    }

    const turns = Array.isArray(r.characters) ? r.characters : [];
    for (const ch of turns) {
      if (ch.observable === false || ch.missing === true || ch.occluded === true) {
        missingOrOccludedTurns += 1;
        continue;
      }
      observableCharacterTurns += 1;
      if (ch.identityCorrect) identityOk += 1;
      if (ch.wardrobeCorrect) wardrobeOk += 1;
    }
  }

  let totalMs = 0;
  for (const a of attempts) {
    const ms = Number(a.elapsedMs);
    if (!Number.isFinite(ms) || ms < 0) {
      throw new Error(`Invalid attempt elapsedMs: ${String(a.elapsedMs)}`);
    }
    totalMs += ms;
  }

  const frameTotal = ratings.length;
  const identity = observableCharacterTurns > 0 ? identityOk / observableCharacterTurns : null;
  const wardrobe = observableCharacterTurns > 0 ? wardrobeOk / observableCharacterTurns : null;
  const count = frameTotal > 0 ? countOk / frameTotal : null;
  const action = frameTotal > 0 ? actionOk / frameTotal : null;
  const firstPassRate = frameTotal > 0 ? firstPass / frameTotal : null;
  const msPerAccepted = accepted > 0 ? totalMs / accepted : null;

  return {
    frameTotal,
    totalAttempts: attempts.length,
    observableCharacterTurns,
    missingOrOccludedTurns,
    identity,
    wardrobe,
    count,
    action,
    firstPass: firstPassRate,
    accepted,
    totalMs,
    msPerAccepted,
    status: accepted === 0 ? "UNACCEPTABLE" : "OK",
  };
}

/**
 * Builds the exact 50-scene stratified G06 studio benchmark deck (40 dev + 10 holdout)
 * plus the 6 hard probe scenes using canonical V43 scenario characters & seeds 4301/4302/4303.
 */
export function buildG06StudioDeck() {
  const categories = [
    { key: "angle", count: 8, holdout: 2 },
    { key: "expression", count: 6, holdout: 1 },
    { key: "fullbody", count: 5, holdout: 1 },
    { key: "duo_dialogue", count: 8, holdout: 2 },
    { key: "interaction", count: 5, holdout: 1 },
    { key: "trio", count: 4, holdout: 1 },
    { key: "action", count: 5, holdout: 1 },
    { key: "object_scenery", count: 5, holdout: 1 },
    { key: "outfit_change", count: 4, holdout: 0 },
  ];
  // Total = 8+6+5+8+5+4+5+5+4 = 50 scenes; Holdout = 2+1+1+2+1+1+1+1+0 = 10 (exact 20%)

  const hardProbes = [
    { id: "probe-01-an-ticket", kind: "interaction", visibleIds: ["v43-char-an"], offscreenIds: [], seeds: [4301, 4302, 4303], note: "An cầm vé đồng, 2 mắt hổ phách, áo vàng" },
    { id: "probe-02-minh-radio", kind: "object_scenery", visibleIds: ["v43-char-an"], offscreenIds: ["v43-char-minh"], seeds: [4301, 4302, 4303], note: "Minh chỉ nói qua bộ đàm — CẤM tự vẽ thêm Minh" },
    { id: "probe-03-clock", kind: "object_scenery", visibleIds: [], offscreenIds: [], seeds: [4301, 4302, 4303], note: "Đồng hồ ga 00:17 không có người" },
    { id: "probe-04-handover", kind: "interaction", visibleIds: ["v43-char-an", "v43-char-minh"], offscreenIds: [], seeds: [4301, 4302, 4303], note: "An trao vé đồng cho Minh" },
    { id: "probe-05-embrace", kind: "interaction", visibleIds: ["v43-char-an", "v43-char-minh"], offscreenIds: [], seeds: [4301, 4302, 4303], note: "Cảnh ôm hai nhân vật tiếp xúc" },
    { id: "probe-06-flashback", kind: "expression", visibleIds: ["v43-char-an"], offscreenIds: [], seeds: [4301, 4302, 4303], note: "Hồi tưởng trước chấn thương — cổ tay trái KHÔNG băng" },
  ];

  const scenes = [];
  let seq = 1;
  for (const cat of categories) {
    for (let i = 0; i < cat.count; i++) {
      const split = i >= cat.count - cat.holdout ? "holdout" : "dev";
      scenes.push({
        id: `v43-g06-s${String(seq).padStart(2, "0")}`,
        category: cat.key,
        split,
        seeds: [4301, 4302, 4303],
        maxRetries: 2,
      });
      seq += 1;
    }
  }

  return { hardProbes, scenes };
}
