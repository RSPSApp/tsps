"use strict";

/**
 * The vampyre juveniles and juvinates of data/vampyre-juveniles.json, looked up by the NPC's own
 * (untransformed) id. Cache names are resolved to ids once the cache is up.
 */
const DATA = require("../data/vampyre-juveniles.json");

let api = null;
/** Base NPC id -> { family, base, held, feral, humans }. */
let byBase = null;
/** Vampyres on their way out of the world (their removal is queued): nothing else acts on them. */
const leaving = new WeakSet();

function init(pluginApi) {
  api = pluginApi;
}

function core() {
  return api.core;
}

function resolve() {
  if (byBase) return byBase;
  const { CacheDefinitions } = core();
  byBase = new Map();
  for (const [key, family] of Object.entries(DATA.families)) {
    const resolved = { ...family, key, holdSeq: CacheDefinitions.getSeqId(family.holdSeq), dustSeq: CacheDefinitions.getSeqId(family.dustSeq) };
    for (const member of family.members) {
      const base = CacheDefinitions.getNpcId(member.npc);
      byBase.set(base, {
        family: resolved,
        base,
        held: CacheDefinitions.getNpcId(member.held),
        feral: member.feral ? CacheDefinitions.getNpcId(member.feral) : null,
        humans: (member.humans ?? []).map((name) => CacheDefinitions.getNpcId(name)),
      });
    }
  }
  return byBase;
}

/** The entry for a vampyre of the data, held or not; null for any other NPC. */
function memberOf(npc) {
  if (!npc?.isNpc?.()) return null;
  return resolve().get(npc.getRealId()) ?? null;
}

/** Every member of the data. */
function members() {
  return [...resolve().values()];
}

/** Whether `npc` is in its held form. */
function isHeld(npc) {
  const member = memberOf(npc);
  return member != null && npc.getId() === member.held;
}

/** Marks `npc` as leaving the world. */
function leave(npc) {
  leaving.add(npc);
}

/** Whether `npc` is leaving the world. */
function isLeaving(npc) {
  return leaving.has(npc);
}

module.exports = { init, core, members, memberOf, isHeld, leave, isLeaving };
