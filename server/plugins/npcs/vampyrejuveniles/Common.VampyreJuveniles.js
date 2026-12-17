"use strict";

/**
 * The vampyre juveniles and juvinates of data/vampyre-juveniles.json, looked up by the NPC's own
 * (untransformed) id. Cache names are resolved to ids once the cache is up.
 */
const DATA = require("../data/vampyre-juveniles.json");

let api = null;
/** Base NPC id -> { family, base, held }. */
let members = null;

function init(pluginApi) {
  api = pluginApi;
}

function core() {
  return api.core;
}

function resolve() {
  if (members) return members;
  const { CacheDefinitions } = core();
  members = new Map();
  for (const [key, family] of Object.entries(DATA.families)) {
    const resolved = { ...family, key, holdSeq: CacheDefinitions.getSeqId(family.holdSeq) };
    for (const member of family.members) {
      const base = CacheDefinitions.getNpcId(member.npc);
      members.set(base, { family: resolved, base, held: CacheDefinitions.getNpcId(member.held) });
    }
  }
  return members;
}

/** The entry for a vampyre of the data, held or not; null for any other NPC. */
function memberOf(npc) {
  if (!npc?.isNpc?.()) return null;
  return resolve().get(npc.getRealId()) ?? null;
}

/** Whether `npc` is in its held form. */
function isHeld(npc) {
  const member = memberOf(npc);
  return member != null && npc.getId() === member.held;
}

module.exports = { init, core, memberOf, isHeld };
