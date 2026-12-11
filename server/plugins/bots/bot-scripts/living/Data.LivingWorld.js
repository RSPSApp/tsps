"use strict";

// What the Living World reads: its own data files (living/data), the game's items through the
// player SDK's data (sdk.data), and the levels' experience table. No game classes: item names
// become ids through sdk.data's item table, prices are the items' Grand Exchange values.

const fs = require("node:fs");
const path = require("node:path");
const { gameData } = require("../../../player-sdk/Data.PlayerSdk");

const DATA = path.join(__dirname, "data");

const SKILLS = Object.freeze([
  "attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic", "cooking", "woodcutting",
  "fletching", "fishing", "firemaking", "crafting", "smithing", "mining", "herblore", "agility", "thieving",
  "slayer", "farming", "runecrafting", "hunter", "construction",
]);
const COMBAT_SKILLS = Object.freeze(["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic"]);
const MELEE = Object.freeze(["attack", "strength", "defence"]);
/** The skills a free-to-play account trains: everything else is a members' method. */
const F2P_SKILLS = new Set([...COMBAT_SKILLS, "cooking", "woodcutting", "fishing", "firemaking", "crafting", "smithing", "mining", "runecrafting"]);
const XP_CAP = 200_000_000;

/** XP for each level 1..99 (index = level), the game's table. */
const LEVEL_XP = (() => {
  const table = [0, 0];
  let points = 0;
  for (let level = 1; level < 99; level++) {
    points += Math.floor(level + 300 * 2 ** (level / 7));
    table.push(Math.floor(points / 4));
  }
  return table;
})();

function levelFor(xp) {
  let level = 1;
  while (level < 99 && xp >= LEVEL_XP[level + 1]) level++;
  return level;
}

const xpFor = (level) => LEVEL_XP[Math.max(1, Math.min(99, Math.floor(level)))];

/** A profile's level in a skill (`xp` is { skill: xp }). */
function levelOf(xp, skill) {
  if (skill === "hitpoints") return Math.max(10, levelFor(Number(xp?.hitpoints) || xpFor(10)));
  return levelFor(Number(xp?.[skill]) || 0);
}

function totalOf(xp) {
  return SKILLS.reduce((sum, skill) => sum + levelOf(xp, skill), 0);
}

/** The combat level, by the game's formula (sdk.data.combatLevel). */
function combatOf(xp) {
  const stats = COMBAT_SKILLS.map((skill) => levelOf(xp, skill));
  try {
    return gameData().combatLevel(stats);
  } catch {
    const [attack, defence, strength, hitpoints, ranged, prayer, magic] = stats;
    const base = 0.25 * (defence + hitpoints + Math.floor(prayer / 2));
    return Math.floor(base + Math.max(0.325 * (attack + strength), 0.325 * Math.floor(ranged * 1.5), 0.325 * Math.floor(magic * 1.5)));
  }
}

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA, name), "utf8"));
const cache = new Map();
function file(name) {
  if (!cache.has(name)) cache.set(name, readJson(name));
  return cache.get(name);
}

/** "Raw herring", "RAW_HERRING", "Tome of water (empty)" → the item table's key. */
function itemKey(name) {
  return String(name).trim().toUpperCase().replace(/['’]/g, "").replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/** An item's id by any spelling of its name, or null when this server has no such item. */
function itemId(name) {
  if (Number.isInteger(name)) return name;
  const items = gameData().items;
  const key = String(name);
  for (const candidate of [key, itemKey(key), `${itemKey(key)}_`]) {
    if (Number.isInteger(items[candidate])) return items[candidate];
  }
  return null;
}

/** An item's name as players see it. */
function itemName(id) {
  return gameData().item(id)?.name ?? `item ${id}`;
}

/** An item's Grand Exchange value (coins are 1). */
const priceCache = new Map();
function priceOf(id) {
  if (id === COINS()) return 1;
  if (!priceCache.has(id)) priceCache.set(id, Math.max(0, Number(gameData().item(id)?.value ?? 0) || 0));
  return priceCache.get(id);
}

let coins = null;
function COINS() {
  coins ??= itemId("COINS") ?? 995;
  return coins;
}

const pretty = (key) => String(key).replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = ([min, max]) => min + Math.random() * (max - min);
const weighted = (entries, weightOf) => {
  const total = entries.reduce((sum, entry) => sum + Math.max(0, weightOf(entry)), 0);
  let roll = Math.random() * total;
  return entries.find((entry) => (roll -= Math.max(0, weightOf(entry))) < 0) ?? entries[0] ?? null;
};

module.exports = {
  SKILLS, COMBAT_SKILLS, MELEE, F2P_SKILLS, XP_CAP, LEVEL_XP,
  levelFor, xpFor, levelOf, totalOf, combatOf, file, itemKey, itemId, itemName, priceOf, COINS, pretty, pick, between, weighted,
};
