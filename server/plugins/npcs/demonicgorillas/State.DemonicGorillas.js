"use strict";

/**
 * Each gorilla's fight: its attack style, missed hits, and the damage it has taken off-prayer.
 * Kept per NPC object, so a respawn (a new NPC) starts over.
 */
const { DEMONIC_FAMILIES, DEMONIC_IDS, TORTURED_IDS, STYLES, KINDS, STYLE_CHANGE_SHOUT } = require("./Data.DemonicGorillas");

const states = new WeakMap();

function kindOf(npcId) {
  if (DEMONIC_IDS.includes(npcId)) return "demonic";
  if (TORTURED_IDS.includes(npcId)) return "tortured";
  return null;
}

/** The demonic gorilla ids of this one's colour, by the style each protects against. */
function familyOf(npcId) {
  return DEMONIC_FAMILIES.find((family) => STYLES.some((style) => family[style] === npcId)) ?? null;
}

/** The style a demonic gorilla protects against: its id says it (and the cache draws the icon). */
function protecting(npc) {
  const family = familyOf(npc.getId());
  return family ? STYLES.find((style) => family[style] === npc.getId()) : null;
}

const oneOf = (choices, random) => choices[Math.floor(random() * choices.length)];

const stylesBut = (except) => STYLES.filter((style) => style !== except);

/**
 * The styles it can go on in after its last miss; `prayed` is the one its target is protected against, or null.
 * - Wiki: a Ranged or Magic miss that wasn't prayed against is followed by the same style or Melee.
 * - rsprox: otherwise by any style but the one protected against, so one that was prayed against always changes.
 */
function nextStyles(style, prayed) {
  return style !== "melee" && style !== prayed ? [style, "melee"] : stylesBut(prayed);
}

function stateOf(npc, random = Math.random) {
  let state = states.get(npc);
  if (!state) {
    state = { kind: kindOf(npc.getRealId()) ?? kindOf(npc.getId()), style: oneOf(STYLES, random), misses: 0, offPrayerHits: 0, offPrayerDamage: 0, unreachable: 0 };
    states.set(npc, state);
  }
  return state;
}

/** A missed hit in its current style. After enough of them it draws its next one; its own again starts a new count, without a scream. */
function countMiss(npc, state, prayed = null, random = Math.random) {
  if (++state.misses < KINDS[state.kind].missesPerSwitch) return;
  const drawn = oneOf(nextStyles(state.style, prayed), random);
  if (drawn === state.style) state.misses = 0;
  else takeStyle(npc, state, drawn);
}

/** One of the other two styles, at random. */
function changeStyle(npc, state, random = Math.random) {
  takeStyle(npc, state, oneOf(stylesBut(state.style), random));
}

/** A new style, with a scream. */
function takeStyle(npc, state, style) {
  state.style = style;
  state.misses = 0;
  state.unreachable = 0;
  npc.forceChat(STYLE_CHANGE_SHOUT);
}

module.exports = { stateOf, kindOf, familyOf, protecting, nextStyles, countMiss, changeStyle };
