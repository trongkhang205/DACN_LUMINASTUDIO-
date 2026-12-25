export type CastEntry = {id:string; name:string; alias?:string|null};
export type CastMatch = {kind:"matched"; id:string} | {kind:"ambiguous"} | {kind:"unlocked"};

export function castKey(value:string) {
  return value.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase();
}

// Callers supply only the roster locked by the author for this project.
export function resolveCast(name:string, roster:CastEntry[]):CastMatch {
  const exact = roster.find(c=>c.id===name.trim());
  if (exact) return {kind:"matched",id:exact.id};
  const key=castKey(name);
  if (!key) return {kind:"unlocked"};
  const names=roster.filter(c=>castKey(c.name)===key);
  const choices=names.length ? names : roster.filter(c=>c.alias && castKey(c.alias)===key);
  if (choices.length>1) return {kind:"ambiguous"};
  return choices.length ? {kind:"matched",id:choices[0].id} : {kind:"unlocked"};
}

export function castMember<T extends CastEntry>(name:string, roster:T[]) {
  const match=resolveCast(name,roster);
  return match.kind==="matched" ? roster.find(c=>c.id===match.id) : undefined;
}

export function invalidCast(names:string[],roster:CastEntry[]) {
  return names.some(name=>{
    const result=resolveCast(name,roster);
    return result.kind==="ambiguous" ||
      (result.kind==="unlocked" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(name));
  });
}

// The AI can narrow the approved scene, but cannot reinsert an avatar the author removed.
export function panelCast(names:string[]|undefined, approved:string[], roster:CastEntry[]) {
  const identities = new Map<string,{name:string;member?:CastEntry}>();
  for (const name of approved) {
    const member=castMember(name,roster);
    identities.set(member?.id ?? castKey(name),{name,member});
  }
  const allowed=[...identities.values()];
  const selected = new Map<string,{name:string;id:string|null}>();
  for (const input of names ?? approved) {
    const key=castKey(input);
    const resolved=castMember(input,roster);
    const candidates=allowed.filter(({name,member})=>
      member ? (resolved ? member.id===resolved.id : castKey(member.name)===key) : castKey(name)===key);
    if (candidates.length!==1) continue;
    const {name,member}=candidates[0];
    selected.set(member?.id ?? key,{name:member?.name ?? name,id:member?.id ?? null});
    if (selected.size===2) break;
  }
  return [...selected.values()];
}
