"use strict";

/**
 * Slayer keys and the Slayer's enchantment: a kill that counts for a Konar task may drop a brimstone
 * key, one for a Krystilia task a Larran's key and, on a roll of its own, a Slayer's enchantment. None is
 * on any monster's own table; a key's chance follows the monster's combat level (Wiki: Brimstone key,
 * Larran's key):
 *
 * - Brimstone key: 1 in 100 + floor((100 - L)^2 / 5) below level 100, 1 in 120 - floor(L / 5)
 *   from 100, capped at 1 in 50 from level 350.
 * - Larran's key: 1 in floor(3/10 x (80 - L)^2) + 100 up to level 80, 1 in floor(-5/27 x L) + 115
 *   up to 350, 1 in 50 above.
 * - Monsters with a Slayer level requirement: the chance is 20% higher. Larran's key: another
 *   15% inside the Wilderness Slayer Cave. An ent never drops it (Wiki, Ent, from Mod Ash).
 * - A superior Slayer monster on a Konar task always drops a brimstone key. On a Krystilia
 *   task it guarantees a Larran's key only inside the Wilderness Slayer Cave.
 *
 * Slayer's enchantment: 1 in 320 - floor(0.8 x hitpoints), capped at 1 in 80 from 300 hitpoints; 1 in 30
 * from a boss (Wiki, from Mod Ash). No Slayer level, cave or superior changes it.
 *
 * Only a kill that counts rolls: Konar's in her area, Krystilia's in the Wilderness. The drop is part of the kill's
 * own loot, added before "npc-drops:roll". A key stands first in it, a brimstone key before a Larran's: live tells the
 * loot tracker and the chat of it with the rest (rsprox 2960 tick 1149, main game; 3329 and 821, Grid Master event
 * worlds: all 182 kills with a key). An enchantment comes after the bones (rsprox 1545 tick 6262, the one such kill
 * found). Only the player who gets a shared kill's loot rolls for one (ours), and nobody does when that isn't the one the
 * kill counts for (a zombie pirate's loot for an Ironman group, ZombiePirates.plugin.js).
 *
 * A kill credited before its loot (`lootLater`: the Alchemical Hydra) has its drop rolled with the credit and added as
 * its death event comes. A kill whose loot is not rolled on its death (the Maggot King's, a sea creature's) leaves the
 * drop where it died, on "slayer:task-kill", or where its boss's "npc-drops:location" says (the Maggot King's arena).
 */
const Data = require("./Data.Slayer");
const Superiors = require("./Superiors.Slayer");
const Tasks = require("./Tasks.Slayer");

const KONAR = 8;
const KRYSTILIA = 7;
const SLAYER_REQUIREMENT_BOOST = 1.2;
const SLAYER_CAVE_BOOST = 1.15;
/** The cave's four map squares (its monsters' spawns lie inside them). */
const WILDERNESS_SLAYER_CAVE = { minX: 3328, minY: 10048, maxX: 3455, maxY: 10175 };

const KEYS = {
  [KONAR]: { obj: "konar_key", denominator: brimstoneDenominator },
  [KRYSTILIA]: { obj: "slayer_wilderness_key", denominator: larranDenominator, caveBoost: true, never: new Set(["Ent"]) },
};
const ENCHANTMENT = "slayer_enchantment";
const BOSS_ENCHANTMENT_DENOMINATOR = 30;

let api = null;
let core = null;
/** The NPC deaths being handled, innermost last: { npc, killer, rolled }. */
const deaths = [];
/** NPC -> the drops of a kill credited before its loot: { player, npcId, items }. */
const waiting = new WeakMap();

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function brimstoneDenominator(level) {
  if (level >= 350) return 50;
  if (level >= 100) return 120 - Math.floor(level / 5);
  return 100 + Math.floor((100 - level) ** 2 / 5);
}

function larranDenominator(level) {
  if (level > 350) return 50;
  if (level > 80) return Math.floor((-5 / 27) * level) + 115;
  return Math.floor((3 / 10) * (80 - level) ** 2) + 100;
}

function definition(npc) {
  return npc.getCurrentDefinition?.() ?? npc.getDefinition?.();
}

function inSlayerCave(location) {
  const { minX, minY, maxX, maxY } = WILDERNESS_SLAYER_CAVE;
  const x = location.getX();
  const y = location.getY();
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

/** The chance (0-1) that this kill drops the key. */
function chance(key, npc) {
  const type = definition(npc);
  if (key.never?.has(type?.getName?.())) return 0;
  // Wiki (Superior slayer monster): a guaranteed brimstone key on a Konar task, but a guaranteed Larran's key only
  // "on-task in the Wilderness Slayer Cave"; elsewhere a Krystilia superior rolls like any other kill.
  if (Superiors.isSuperior(npc) && (!key.caveBoost || inSlayerCave(npc.getLocation()))) return 1;
  const level = Math.max(1, type?.getCombatLevel?.() ?? 1);
  let result = 1 / key.denominator(level);
  if ((type?.getSlayerLevel?.() ?? 0) > 1) result *= SLAYER_REQUIREMENT_BOOST;
  if (key.caveBoost && inSlayerCave(npc.getLocation())) result *= SLAYER_CAVE_BOOST;
  return result;
}

/** 1 in this many Krystilia task kills of this NPC drops a Slayer's enchantment. */
function enchantmentDenominator(npc, npcId = npc.getId?.()) {
  if (Data.isBoss(npcId)) return BOSS_ENCHANTMENT_DENOMINATOR;
  return 320 - Math.floor((Math.min(300, definition(npc)?.getHitpoints?.() ?? 0) * 8) / 10);
}

/** The items a kill drops for its player's Slayer (a kill only counted as on task, `offTask`, is no task's). */
function roll({ player, npc, npcId, offTask }, random = Math.random) {
  // A kill that only counts as on task has no master's key, unless a relic gives them (Raging Echoes' Slayer Master:
  // "slayer:keys-anywhere" lists the masters whose key may drop from any kill, on task or not: Wiki "killing monsters").
  const query = { player, npc, offTask: offTask === true, masters: [] };
  api.emitCustomEvent("slayer:keys-anywhere", query);
  const masters = new Set(query.masters);
  const taskMaster = offTask ? null : Tasks.current(player)?.masterId;
  if (taskMaster != null) masters.add(taskMaster);
  const won = [];
  for (const master of masters) {
    const key = KEYS[master];
    if (key && random() < chance(key, npc)) won.push(key.obj);
  }
  // Only the task itself: the relics and league rules behind "slayer:keys-anywhere" give keys.
  if (taskMaster === KRYSTILIA && random() < 1 / enchantmentDenominator(npc, npcId)) won.push(ENCHANTMENT);
  return won.map((obj) => core.CacheDefinitions.getObjId(obj)).filter((itemId) => itemId != null);
}

/**
 * "npc-drops:add", and "slayer:kill-drops" { player, npc, npcId, drops } from a plugin that rolls a kill's loot itself
 * (revenants, the Wilderness bosses): the killer's drops join the kill's. With a `killer` who isn't the `player` the loot
 * is somebody else's than the kill, which then has none. NpcDrops hears a death before Tasks.Slayer.js takes it off the
 * task. `slayer` marks them for a monster with loot of its own (SlayerDrops.NpcDrops.js).
 */
function joinLoot({ player, killer = player, npc, npcId, drops }) {
  const death = deaths.at(-1);
  if (!npc || death?.npc !== npc || death.killer !== killer || death.rolled || !Array.isArray(drops)) return;
  death.rolled = true;
  if (killer !== player) return;
  let items = [];
  const held = waiting.get(npc);
  if (held?.player === player) {
    waiting.delete(npc);
    items = held.items;
  } else {
    const kill = Tasks.killFor(player, npc, npcId);
    if (kill) items = roll({ player, npc, ...kill });
  }
  const enchantment = core.CacheDefinitions.getObjId(ENCHANTMENT);
  for (const itemId of [...items].reverse()) {
    drops.splice(itemId === enchantment ? 1 : 0, 0, { itemId, amount: 1, noted: false, slayer: true });
  }
}

/** "slayer:task-kill", sent before the kill is taken off the task: a kill whose loot these drops did not join. */
function taskKill(kill, random = Math.random) {
  const { player, npc, npcId, lootLater, loot } = kill;
  const death = deaths.at(-1);
  if (loot === false || (death?.rolled && death.npc === npc)) return;
  const items = roll(kill, random);
  if (lootLater) waiting.set(npc, { player, npcId, items });
  else for (const itemId of items) place(player, npc, npcId, itemId);
}

function place(player, npc, npcId, itemId) {
  const where = { player, npc, npcId: npcId ?? npc.getId?.(), location: npc.getLocation(), public: false };
  api.emitCustomEvent("npc-drops:location", where);
  api.emitCustomEvent("npc-drops:place", { player, npc, drops: [{ itemId, amount: 1 }], location: where.location, area: where.area, exit: where.exit, lostWithDeath: where.lostWithDeath });
}

/** The death event of a kill credited before it: drops its loot did not take are put down now. */
function npcDied({ npc }) {
  const held = waiting.get(npc);
  if (!held) return;
  waiting.delete(npc);
  for (const itemId of held.items) place(held.player, npc, held.npcId, itemId);
}

function attach(pluginApi) {
  pluginApi.onCustomEvent("npc-death:started", ({ npc, killer }) => deaths.push({ npc, killer, rolled: false }));
  pluginApi.onCustomEvent("npc-death:finished", () => deaths.pop());
  pluginApi.onCustomEvent("npc-drops:add", joinLoot);
  pluginApi.onCustomEvent("slayer:kill-drops", joinLoot);
  pluginApi.onCustomEvent("slayer:task-kill", taskKill);
  pluginApi.onNpcDeath(npcDied);
}

module.exports = { init, attach, taskKill, chance, brimstoneDenominator, larranDenominator, enchantmentDenominator };
