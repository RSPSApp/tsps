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
 * Every harvested trap, and every butterfly or moth caught, also finds one seed, "You find an extra Guam seed while
 * hunting!" (`trapSeeds`: herb, tree, hardwood and fruit tree seeds, weighted by how often each came in Faux's
 * Demonic Pacts streams; the Wiki names only "a random herb seed or tree seed" and gives no chances). A banked
 * catch says so as Endless Harvest's gathers do ("You bank the Red chinchompa you would have gained, giving you a
 * total of 500."), and counts twice toward the league's hunting tasks, as its loot does.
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

/** The seeds a catch can find and their weights (`trapSeeds`: [ItemIdentifiers key, weight]), as item ids. */
function trapSeeds() {
  return effect.trapSeeds
    .map(([key, weight]) => [core.ItemIdentifiers[key], weight])
    .filter(([id, weight]) => Number.isInteger(id) && weight > 0);
}

/** One seed, by weight (`trapSeeds`), or null when the table names none. */
function rollSeed() {
  const seeds = trapSeeds();
  const total = seeds.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = Math.random() * total;
  for (const [id, weight] of seeds) {
    roll -= weight;
    if (roll < 0) return id;
  }
  return seeds.length > 0 ? seeds[seeds.length - 1][0] : null;
}

/** "You find an extra Guam seed while hunting!" ("...an extra Acorn...": the item's own name). */
function seedLine(seedId) {
  const name = core.ItemDefinition.forId(seedId)?.getName?.();
  return name ? `You find an extra ${name} while hunting!` : null;
}

/** "You bank the Red chinchompa you would have gained, giving you a total of 500.": the bank's total after the deposit. */
function bankedLine(player, itemId) {
  const item = core.ItemDefinition.forId(itemId)?.getName?.();
  if (!item) return null;
  const total = player.getBank(core.Bank.getTabForItem(player, itemId)).getAmount(itemId);
  return Common.message("harvestBanked", { item, total: total.toLocaleString("en-US") });
}

/**
 * Double loot, XP and the catch's count toward the league's hunting tasks (`catches`: Faux's Demonic Pacts
 * stream completed "Catch 500 Chinchompas" as his banked red chinchompas reached 500, 250 harvests);
 * the loot to the bank while the toggle is on (what it has no room for stays with the trap's own delivery),
 * and a seed. Lines as that stream's chat has them, before the trap's own: the seed, then each banked item.
 * They go on `request.lines`, which the trap sends only when the catch is collected (none on a refused Check).
 */
function trapRewards(request) {
  const { player } = request;
  if (!active(player)) return;
  request.xp *= effect.trapMultiplier;
  request.catches = (request.catches ?? 1) * effect.trapMultiplier;
  const rewards = request.rewards.map(([itemId, amount]) => [itemId, amount * effect.trapMultiplier]);
  const banks = Toggles.on(player, effect.bankToggle);
  const seed = rollSeed();
  const lines = request.lines ?? (request.lines = []);
  let seedLeft = null;
  if (seed !== null) {
    lines.push(seedLine(seed));
    if (!banks || !Common.bank(player, seed, 1)) seedLeft = [seed, 1];
  }
  const left = banks
    ? rewards.filter(([itemId, amount]) => {
      if (!Common.bank(player, itemId, amount)) return true;
      lines.push(bankedLine(player, itemId));
      return false;
    })
    : rewards;
  request.rewards = seedLeft ? left.concat([seedLeft]) : left;
  request.lines = lines.filter(Boolean);
}

/**
 * A butterfly or moth caught (netted or barehanded, `hunter:success` "butterfly") finds a seed too: no trap
 * to carry it, so it goes to the bank while the toggle is on, else the inventory, else the ground.
 * Faux's stream: every moonlight and sunlight moth he caught barehanded had its seed line. Butterflies and
 * netted catches finding one too is ours: no recording shows either, and the Wiki names only traps.
 */
function caught(event) {
  const { player, method } = event;
  if (method !== "butterfly" || !active(player)) return;
  const seed = rollSeed();
  if (seed === null) return;
  const line = seedLine(seed);
  if (line) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, line);
  if (Toggles.on(player, effect.bankToggle) && Common.bank(player, seed, 1)) return;
  const item = new core.Item(seed, 1);
  if (player.getInventory().getAddableAmount(item) >= 1) player.getInventory().adds(seed, 1);
  else core.ItemOnGroundManager.registerLocation(player, item, player.getLocation().clone());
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
  api.onCustomEvent("hunter:success", caught);
  api.onCustomEvent("hunter:jar-kept", jarKept);
  api.onCustomEvent("hunter:impling-loot", implingLoot);
  api.onCustomEvent("hunter:rumour-reward", rumourReward);
  api.onCustomEvent("hunter:sack-rolls", sackRolls);
  api.onCustomEvent("quetzals:whistle-charge", whistleCharge);
};
