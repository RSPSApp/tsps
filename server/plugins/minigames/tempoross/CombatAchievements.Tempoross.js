"use strict";

/**
 * Tempoross's Combat Achievements (plugins/achievements/combatachievements/): the subdued
 * count, and the tasks the fight decides - five fires doused in one fight, a mast or totem
 * repaired, both cannons on both ships loaded, a solo win with no fire, torrent or wave hit,
 * ten permits from one win, and the angler outfit at the win. The per-fight counts live here.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Tempoross#Combat_Achievements
 */

const Shared = require("./Shared.Tempoross");
const Records = require("./Records.Tempoross");

/** The cache's own numbers (task ids 356, 360 and 358). */
const FIRES_FOR_MASTER_OF_BUCKETS = 5;
const CANNONS_FOR_FIRE_IN_THE_HOLE = 4;
const PERMITS_FOR_WHY_COOK = 10;

/** The four slots' regular and spirit pieces; the Wiki lets a player mix the two sets. */
const ANGLER = [
  ["HEAD_SLOT", "ANGLER_HAT", "SPIRIT_ANGLER_HEADBAND"],
  ["BODY_SLOT", "ANGLER_TOP", "SPIRIT_ANGLER_TOP"],
  ["LEG_SLOT", "ANGLER_WADERS", "SPIRIT_ANGLER_WADERS"],
  ["FEET_SLOT", "ANGLER_BOOTS", "SPIRIT_ANGLER_BOOTS"],
];

/** fight -> { doused: Map(player, count), cannons: Map(player, Set(crate)), hit: Set(player) }. */
const fights = new WeakMap();

function stateOf(fight) {
  let state = fights.get(fight);
  if (!state) fights.set(fight, state = { doused: new Map(), cannons: new Map(), hit: new Set() });
  return state;
}

const complete = (player, task) => Shared.api()?.emitCustomEvent("combat-achievements:complete", { player, task });

/** A fire this player put out, by Douse or a bucket of water on it. */
function doused(fight, player) {
  const state = stateOf(fight);
  const count = (state.doused.get(player) ?? 0) + 1;
  state.doused.set(player, count);
  if (count >= FIRES_FOR_MASTER_OF_BUCKETS) complete(player, "Master of Buckets");
}

/** A harpoonfish loaded into one of the four crates; the same crate twice is still one. */
function loaded(fight, player, crate) {
  const state = stateOf(fight);
  let crates = state.cannons.get(player);
  if (!crates) state.cannons.set(player, crates = new Set());
  crates.add(crate);
  if (crates.size >= CANNONS_FOR_FIRE_IN_THE_HOLE) complete(player, "Fire in the Hole!");
}

/** A wave, fire or torrent this player did not avoid (The Lone Angler). */
function hit(fight, player) {
  stateOf(fight).hit.add(player);
}

/** "Calm Before the Storm": any mast or totem repaired. */
function repaired(player) {
  complete(player, "Calm Before the Storm");
}

/** At the win, with the permits the victory awarded and the count it made. */
function subdued(fight, player, { permits = 0, kills = 0 } = {}) {
  const state = stateOf(fight);
  const api = Shared.api();
  api?.emitCustomEvent("combat-achievements:kill", { player, monster: "Tempoross", count: kills });
  // Dress first, then Why Cook?, as recorded (rsprox 552 t19081 and t19557). A task that is
  // missed sends the recorded failure line, not just a silent no-completion.
  const failed = (task, reason) => api?.emitCustomEvent("combat-achievements:failed", { player, task, reason });
  if (wearsAngler(player)) complete(player, "Dress Like You Mean It");
  else failed("Dress Like You Mean It", "You did not wear a variation of the full angler outfit.");
  if (permits >= PERMITS_FOR_WHY_COOK) complete(player, "Why Cook?");
  else failed("Why Cook?", "You did not earn enough permits.");
  if (fight.cove?.crew === 1 && !state.hit.has(player)) complete(player, "The Lone Angler");
}

/** All four slots filled from the angler and spirit angler sets, in any mix (Wiki). */
function wearsAngler(player) {
  const { Equipment, ItemIdentifiers } = Shared.core();
  const items = player.getEquipment().getItems();
  return ANGLER.every(([slot, angler, spirit]) => {
    const id = items[Equipment[slot]]?.getId?.();
    return id === ItemIdentifiers[angler] || id === ItemIdentifiers[spirit];
  });
}

/** At login: the subdued count, so earlier wins finish the kill-count tasks. */
function answerKillCount(request) {
  const kills = Records.kills(request.player);
  if (kills > 0) request.counts.Tempoross = kills;
}

function attachCombatAchievements(api) {
  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
}

module.exports = {
  attachCombatAchievements, subdued, doused, loaded, hit, repaired, wearsAngler, answerKillCount,
};
