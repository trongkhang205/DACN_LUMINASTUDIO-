export function makePairs(sceneIds, seeds, factor) {
  if (!Array.isArray(sceneIds) || sceneIds.length === 0) {
    throw new Error("sceneIds must be a non-empty array");
  }
  if (!Array.isArray(seeds) || seeds.length === 0) {
    throw new Error("seeds must be a non-empty array");
  }
  if (!factor || typeof factor !== "object" || !factor.name || !("baselineValue" in factor) || !("candidateValue" in factor)) {
    throw new Error("factor must define name, baselineValue and candidateValue");
  }

  const pairs = [];
  let idx = 0;
  for (const sceneId of sceneIds) {
    for (const seed of seeds) {
      const order = idx % 2 === 0 ? ["A", "B"] : ["B", "A"];
      pairs.push({
        pairId: `${sceneId}_s${seed}_${factor.name}`,
        sceneId,
        seed,
        factorName: factor.name,
        order,
        bypassCache: true,
        blindLabels: { left: order[0] === "A" ? "baseline" : "candidate", right: order[1] === "A" ? "baseline" : "candidate" },
        baseline: { [factor.name]: factor.baselineValue },
        candidate: { [factor.name]: factor.candidateValue },
      });
      idx += 1;
    }
  }
  return pairs;
}
