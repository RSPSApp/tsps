"use strict";

/**
 * Permanent Deadman's extra drops (https://oldschool.runescape.wiki/w/Deadman_Mode, "Charms" and
 * "Global loot table"): a monster of combat level 200 or more may drop a charm, and a monster in the
 * Wilderness rolls a table of Ancient Warriors' weapons, likelier the higher its level, four times as
 * often for a boss Slayer task monster. Neither drops for a character with PvP protection left
 * ("Beginning protection") or for a kill in an instance (the global table's own rule; ours for charms). A monster of
 * combat level 100 or more may also drop a tier 5 archaic emblem, 1 in 300, with or without protection.
 *
 * Not known: the charms' drop rate is on no Wiki page, so CHARM_CHANCE is ours. Breach monsters and the
 * Deadman's chest have their own tables.
 */
const Common = require("./Common.DeadmanMode");

const CHARM_MIN_LEVEL = 200;
// ponytail: unconfirmed rate (no Wiki page lists it); 1 charm in 200 qualifying kills until one is found.
const CHARM_CHANCE = 1 / 200;
const CHARMS = Object.values(Common.CHARM);
const EMBLEM_MIN_LEVEL = 100;
const EMBLEM_CHANCE = 1 / 300;
const EMBLEM_TIER_5 = 12751; // Archaic emblem (tier 5), the tradeable one

const REGULAR_MODIFIER = 16;
const BOSS_MODIFIER = 4;
/** Wilderness monsters a boss Slayer task can assign (Wiki: "counts as a boss monster"). */
const BOSS = /^(Callisto|Artio|Venenatis|Spindel|Vet'ion|Calvar'ion|Chaos Elemental|Chaos Fanatic|Crazy archaeologist|Scorpia|King Black Dragon)\b/i;

/** The table's six weapons, in eighths: Statius's warhammer, Vesta's longsword and spear, Zuriel's staff, 50 javelins, 50 throwing axes. */
const TABLE = [
  { itemId: 22622, amount: 1, weight: 1 },
  { itemId: 22613, amount: 1, weight: 1 },
  { itemId: 22610, amount: 1, weight: 1 },
  { itemId: 22647, amount: 1, weight: 1 },
  { itemId: 22636, amount: 50, weight: 2 },
  { itemId: 22634, amount: 50, weight: 2 },
];
const TABLE_WEIGHT = 8;

let core;

/** The chance of rolling the global table for a kill of a monster of this combat level (Wiki: Rate of access). */
function tableChance(level, boss) {
  const modifier = boss ? BOSS_MODIFIER : REGULAR_MODIFIER;
  if (level >= 501) return 1 / (250 * modifier);
  if (level >= 101) return 1 / (Math.floor(1187.5 - level * 1.875) * modifier);
  return 1 / ((1000 + Math.floor((100 - level) ** 2)) * modifier);
}

function pickWeapon() {
  let roll = Math.random() * TABLE_WEIGHT;
  for (const entry of TABLE) {
    roll -= entry.weight;
    if (roll < 0) return { itemId: entry.itemId, amount: entry.amount };
  }
  return { itemId: TABLE[0].itemId, amount: TABLE[0].amount };
}

function definition(npc) {
  return npc.getCurrentDefinition?.() ?? npc.getDefinition?.();
}

/** `npc-drops:roll` { player, npc, drops }: every NPC kill's drops, in place. */
function roll({ player, npc, drops }) {
  if (!npc || !Array.isArray(drops) || !Common.participant(player)) return;
  const def = definition(npc);
  const level = Number(def?.getCombatLevel?.());
  if (!(level > 0)) return;
  // Charms and the global table are for a character with no protection left, outside an instance.
  if (!player.getPrivateArea?.() && !Common.protectedPlayer(player)) {
    if (level >= CHARM_MIN_LEVEL && Math.random() < CHARM_CHANCE) {
      drops.push({ itemId: CHARMS[Math.floor(Math.random() * CHARMS.length)], amount: 1 });
    }
    if (core.Wilderness.isInLocation(npc.getLocation?.()) && Math.random() < tableChance(level, BOSS.test(String(def?.getName?.() ?? "")))) {
      drops.push(pickWeapon());
    }
  }
  // Wiki (Archaic emblem): "a tier 5 emblem may be received from any NPC with a combat level of 100 or higher at a rate of 1/300".
  if (level >= EMBLEM_MIN_LEVEL && Math.random() < EMBLEM_CHANCE) drops.push({ itemId: EMBLEM_TIER_5, amount: 1 });
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  core = api.core;
  api.onCustomEvent("npc-drops:roll", roll);
};

module.exports._test = { tableChance, roll };
