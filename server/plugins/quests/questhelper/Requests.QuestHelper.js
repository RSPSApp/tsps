"use strict";
// The evaluator asks for state it was not given: `requests: [{kind, id}]` alongside `MISSING_STATE`.
// The browser answers them in QuestHelperPlugin.onMessage by recording the ids and including them
// in every later snapshot. A headless snapshot is built from server state, so nothing would ever
// answer them — the first step that reads a puzzle varbit (Ernest the Chicken's levers, for
// example) would come back as `activeStep: null`, which looks like a quest bug.
//
// Only what the server actually knows is filled. An unfillable request is reported instead of
// guessed: a made-up varp would make the guide disagree with the game for no visible reason.
const MAX_REQUESTS = 256;

/** Splits an evaluator request list into the ids a headless snapshot can satisfy and the rest. */
function classify(requests) {
  const varbits = new Set();
  const objects = new Set();
  const unsupported = [];
  for (const request of (Array.isArray(requests) ? requests : []).slice(0, MAX_REQUESTS)) {
    const kind = String(request?.kind ?? "").split(".")[0];
    const id = Number(request?.id);
    if (!Number.isSafeInteger(id) || id < 0) continue;
    if (kind === "varbit" || kind === "varbitDefinition") varbits.add(id);
    // A loc's cache definition ("objectDefinitions", or one field of one: "objectDefinitions.name").
    else if (kind === "objectDefinitions") objects.add(id);
    else unsupported.push({ kind, id });
  }
  const sorted = (set) => [...set].sort((a, b) => a - b);
  return { varbits: sorted(varbits), objects: sorted(objects), unsupported };
}

/**
 * A copy of `snapshot` with the requested varbits and their definitions added, or null when none
 * could be read. `read.varbit(id)` is the server's own reader for the player's current value;
 * `read.definition(id)` is the cache's bit layout. QuestHelperRuntime.authoritative() then packs
 * each value back into its parent varp, so the evaluator sees both the varbit and the varp.
 */
function fillRequested(snapshot, requests, read) {
  const { varbits, objects, unsupported } = classify(requests);
  const values = { ...(snapshot.varbits ?? {}) };
  const definitions = { ...(snapshot.varbitDefinitions ?? {}) };
  const ids = [];
  for (const id of varbits) {
    const definition = read.definition(id);
    const value = read.varbit(id);
    if (!definition || !Number.isFinite(value)) continue;
    const varp = definition.baseVar ?? definition.varp;
    const lsb = definition.startBit ?? definition.lsb;
    const msb = definition.endBit ?? definition.msb;
    if (!Number.isInteger(varp) || !Number.isInteger(lsb) || !Number.isInteger(msb)) continue;
    definitions[id] = { varp, lsb, msb };
    values[id] = value | 0;
    ids.push(id);
  }
  // Loc definitions as the player's client holds them: `read.objectDefinition(id)` gives the
  // evaluator's field names, the multi-loc already resolved for this player. The browser sends the
  // ones it has loaded; a headless snapshot carries none until the evaluator asks.
  const locs = { ...(snapshot.objectDefinitions ?? {}) };
  const objectIds = [];
  for (const id of read.objectDefinition ? objects : []) {
    const definition = read.objectDefinition(id);
    if (!definition) continue;
    locs[id] = definition;
    objectIds.push(id);
  }
  if (ids.length === 0 && objectIds.length === 0) return null;
  const filled = { ...snapshot, varbits: values, varbitDefinitions: definitions };
  if (objectIds.length) filled.objectDefinitions = locs;
  return { snapshot: filled, ids, objectIds, unsupported };
}

/**
 * A loc's cache definition in the evaluator's field names (RuneLite's ObjectComposition), or null for
 * an id the cache does not have. `impostor` is the multi-loc this player sees, picked from the
 * transforms by its varbit or varp as the client does (LocType.transform); `vars` reads the
 * player's own values.
 */
function locDefinition(getObject, id, vars, nested = false) {
  let loc;
  try { loc = getObject(id); } catch { return null; }
  if (!loc) return null;
  const transforms = Array.isArray(loc.transforms) && loc.transforms.length ? [...loc.transforms] : null;
  let impostor = null;
  if (transforms && !nested) {
    const index = loc.transformVarbit !== -1 ? vars.varbit(loc.transformVarbit)
      : loc.transformVarp !== -1 ? vars.varp(loc.transformVarp) : -1;
    const target = index >= 0 && index < transforms.length - 1 && transforms[index] !== -1
      ? transforms[index] : transforms[transforms.length - 1];
    impostor = target === -1 ? null : locDefinition(getObject, target, vars, true);
  }
  return {
    id,
    name: loc.name ?? "null",
    actions: Array.from({ length: 5 }, (_, index) => loc.actions?.[index] ?? null),
    sizeX: loc.sizeX ?? 1,
    sizeY: loc.sizeY ?? 1,
    mapSceneId: loc.mapSceneId ?? -1,
    mapIconId: loc.mapFunctionId ?? -1,
    impostorIds: transforms,
    impostor,
  };
}

module.exports = { classify, fillRequested, locDefinition, MAX_REQUESTS };
