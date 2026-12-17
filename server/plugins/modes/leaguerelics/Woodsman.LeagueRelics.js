/**
 * Woodsman (https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Relics), Demonic Pacts' tier 2
 * relic: Fletching makes everything at once (the stackable ammunition 10 times the usual a cycle),
 * chopped logs are burnt for their full Firemaking XP while its burn toggle is on (the default).
 * With Endless Harvest the doubled logs are burnt too (two sets, Firemaking XP for both; Endless
 * Harvest pays the extra set's Woodcutting XP for a consumed gather), and nothing is banked. Every
 * burnt log is a lit log to the league (`league:log-burnt` with `tasks`: the "Burn X logs" tasks count it).
 * and in Hunter every catch succeeds, traps look for prey faster (ours: every 2 ticks instead of
 * 5) and give double loot and XP, sent to the bank while its bank toggle is on (the default) and
 * the bank has room, and impling jars never break and give their loot doubled and noted
 * (`hunter:impling-loot`, before the jar's clue rolls). A Hunters' rumour pays double XP
 * (`hunter:rumour-reward`), a Hunters' loot sack rolls its loot twice as many times
 * (`hunter:sack-rolls`; its rare rolls stay one each), and a quetzal whistle keeps its charge
 * (`quetzals:whistle-charge`; an empty one still needs recharging).
 * Every harvested trap also gives one random herb or tree seed (the Wiki's two seed lists, `trapSeeds`; ours: all
 * twenty equally likely, the Wiki gives no chances).
 */
const Common = require("./Common.LeagueRelics");
const Toggles = require("./Toggles.LeagueRelics");

let api;
let core;
let effect;

function active(player) {
  return Common.effectActive(player, effect);
}

function allAtOnce(request) {
  if (!active(request.player)) return;
  const actions = Common.batchActions(effect, request);
  if (actions) request.actions = Math.max(request.actions, actions);
}

function burning(player) {
  return active(player) && Toggles.on(player, effect.burnToggle);
}

function logXp(logId) {
  const fire = { logId, xp: null };
  api.emitCustomEvent("firemaking:log-xp", fire);
  return fire.xp;
}

/** Endless Harvest's sets: the doubled logs are burnt with the rest. */
function sets(player) {
  const harvest = Common.data.effects.endlessHarvest;
  return Common.effectActive(player, harvest) ? harvest.multiplier : 1;
}

/** A chopped log is burnt: its Firemaking XP, nothing to carry, and a lit log for the tasks. */
function burn(request) {
  const { player, itemId, amount } = request;
  if (request.stored >= amount || request.skill !== core.Skill.WOODCUTTING || !burning(player)) return;
  const xp = logXp(itemId);
  if (!(xp > 0)) return;
  const burnt = (amount - request.stored) * sets(player);
  player.getSkillManager().addExperiences(core.Skill.FIREMAKING, xp * burnt);
  request.stored = amount;
  request.consumed = true;
  api.emitCustomEvent("league:log-burnt", { player, itemId, amount: burnt, tasks: true });
}

/** Burnt logs need no room. */
function room(request) {
  if (!request.room && request.skill === core.Skill.WOODCUTTING && burning(request.player) && logXp(request.itemId) > 0) request.room = true;
}

function catchChance(request) {
  if (active(request.player)) request.chance = 1;
}

function lure(request) {
  if (active(request.player)) request.ticks = Math.min(request.ticks, effect.lureTicks);
}

let seedIds = null;

/** The item ids of the Wiki's herb and tree seeds, found once by cache name. */
function trapSeeds() {
  if (seedIds) return seedIds;
  const wanted = new Set(effect.trapSeeds);
  seedIds = [];
  const cache = core.CacheDefinitions;
  for (let id = 0; id < cache.getCounts().items && seedIds.length < wanted.size; id++) {
    const definition = cache.getItem(id);
    if (definition && wanted.has(definition.name) && definition.noteTemplate < 0 && definition.placeholderTemplate < 0
      && !seedIds.some((known) => cache.getItem(known).name === definition.name)) seedIds.push(id);
  }
  return seedIds;
}

/** Double loot and XP; the loot to the bank while the toggle is on (what it has no room for stays with the trap's own delivery). */
function trapRewards(request) {
  if (!active(request.player)) return;
  request.xp *= effect.trapMultiplier;
  const rewards = request.rewards.map(([itemId, amount]) => [itemId, amount * effect.trapMultiplier]);
  const seeds = trapSeeds();
  if (seeds.length > 0) rewards.push([seeds[Math.floor(Math.random() * seeds.length)], 1]);
  request.rewards = Toggles.on(request.player, effect.bankToggle)
    ? rewards.filter(([itemId, amount]) => !Common.bank(request.player, itemId, amount))
    : rewards;
}

function jarKept(request) {
  if (active(request.player)) request.kept = true;
}

function implingLoot(request) {
  if (!active(request.player)) return;
  request.rewards = request.rewards.map(([itemId, amount]) => (Common.multipliable(itemId)
    ? [Common.noted(itemId), amount * effect.implingLootMultiplier]
    : [itemId, amount]));
}

function rumourReward(request) {
  if (active(request.player)) request.xp *= effect.rumourXpMultiplier;
}

function sackRolls(request) {
  if (active(request.player)) request.rolls *= effect.sackRollMultiplier;
}

function whistleCharge(request) {
  if (active(request.player)) request.kept = true;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.woodsman;
  api.onCustomEvent("skills:actions-per-cycle", allAtOnce);
  api.onCustomEvent("storage:gather", burn);
  api.onCustomEvent("storage:room", room);
  api.onCustomEvent("hunter:catch-chance", catchChance);
  api.onCustomEvent("hunter:lure-interval", lure);
  api.onCustomEvent("hunter:rewards", trapRewards);
  api.onCustomEvent("hunter:jar-kept", jarKept);
  api.onCustomEvent("hunter:impling-loot", implingLoot);
  api.onCustomEvent("hunter:rumour-reward", rumourReward);
  api.onCustomEvent("hunter:sack-rolls", sackRolls);
  api.onCustomEvent("quetzals:whistle-charge", whistleCharge);
};
