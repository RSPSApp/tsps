"use strict";

// The Living World's people: every account it plays, on paper and in the game. A profile is a whole
// account as the background knows it, its levels (xp by skill), its bank (items by id), its quests,
// its personality and build, and what it is doing now. Saved as one JSON file under data/saves.
//
//   { name, persona, build, mode, xp: { skill: xp }, items: { id: amount }, quests: [keys], qp,
//     doing: { kind, key, label, left (minutes), at: [x, y, z], ... } | null, lastAt, lastPlace,
//     record: { kills, deaths, bossKills: { key: n }, games: { key: n }, quests, jobs }, feed: [lines] }

const fs = require("node:fs");
const path = require("node:path");
const D = require("./Data.LivingWorld");

const VERSION = 1;

/**
 * Personalities: what a profile likes to do. `weights` weigh its skilling choices by skill (melee
 * covers attack, strength, defence and hitpoints); `pk`, `boss`, `minigame`, `quest` the chance it
 * picks such a job when it can.
 */
const PERSONAS = Object.freeze({
  skiller: { weight: 22, weights: { melee: 0.3, ranged: 0.3, magic: 0.6, woodcutting: 1.6, mining: 1.6, fishing: 1.6, cooking: 1.3, firemaking: 1.2, smithing: 1.3, crafting: 1.3, fletching: 1.3 }, pk: 0, boss: 0.05, minigame: 0.15, quest: 0.3 },
  fighter: { weight: 20, weights: { melee: 2.4, ranged: 1.4, magic: 1.1, prayer: 1.4, slayer: 2 }, pk: 0.04, boss: 0.25, minigame: 0.12, quest: 0.3 },
  pker: { weight: 9, weights: { melee: 2.2, ranged: 1.8, magic: 1.6, prayer: 1.6 }, pk: 0.45, boss: 0.1, minigame: 0.05, quest: 0.2 },
  quester: { weight: 14, weights: { melee: 1, agility: 1.5, thieving: 1.3, herblore: 1.3 }, pk: 0, boss: 0.08, minigame: 0.12, quest: 0.7 },
  tryhard: { weight: 10, weights: { melee: 1.5, slayer: 1.8, agility: 1.3, runecrafting: 1.3 }, pk: 0.03, boss: 0.35, minigame: 0.2, quest: 0.6 },
  casual: { weight: 25, weights: {}, pk: 0.01, boss: 0.04, minigame: 0.15, quest: 0.25 },
});

const PREFIX = ["Iron", "Dark", "Old", "Big", "Lil", "Mr", "Sir", "Lady", "Red", "Blue", "Green", "Swift", "Lucky", "Grim", "Wild", "Frost", "Storm", "Shadow", "Silver", "Gold", "Zero", "Epic", "Pure", "Mad", "Lazy", "Brave", "Sneaky", "Holy", "Rune", "Dragon"];
const STEM = ["wolf", "fox", "bear", "hawk", "pk", "tank", "skiller", "fisher", "miner", "slayer", "mage", "ranger", "knight", "noob", "pure", "zerk", "main", "lord", "king", "queen", "ninja", "bob", "guthix", "zammy", "sara", "duck", "cow", "goblin", "imp", "jad"];

/** A name players might pick: "Swiftfox92", "Lil zerk", "Dark mage 7". At most 12 characters. */
function makeName(taken) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const prefix = D.pick(PREFIX);
    const stem = D.pick(STEM);
    const style = Math.random();
    let name = style < 0.4 ? `${prefix}${stem}` : style < 0.7 ? `${prefix} ${stem}` : `${prefix}${stem}${Math.floor(Math.random() * 999)}`;
    if (Math.random() < 0.25) name = `${name}${Math.floor(Math.random() * 99)}`;
    name = name.slice(0, 12).trim();
    if (!taken.has(name.toLowerCase())) {
      taken.add(name.toLowerCase());
      return name;
    }
  }
  throw new Error("No free Living World name");
}

/** Builds (data/builds.json): main, skiller, pures; caps and interests weigh what a profile trains. */
function builds() {
  return D.file("builds.json").builds;
}

function capOf(profile, skill) {
  const build = builds()[profile.build];
  if (!build) return 99;
  if (build.caps?.[skill] !== undefined) return build.caps[skill];
  if ((build.limit ?? []).includes(skill)) return build.limitLevel?.[skill] ?? (skill === "defence" ? 1 : skill === "prayer" ? 52 : 1);
  return 99;
}

const peaceful = (profile) => builds()[profile.build]?.peaceful === true || profile.build === "skiller";

/** Starting levels for a new profile: novices to maxed, most in between. */
const TIERS = Object.freeze([
  { id: "novice", weight: 30, levels: [1, 30] },
  { id: "intermediate", weight: 35, levels: [20, 60] },
  { id: "advanced", weight: 22, levels: [45, 80] },
  { id: "expert", weight: 10, levels: [65, 95] },
  { id: "endgame", weight: 3, levels: [85, 99] },
]);

function newProfile(taken) {
  const persona = D.weighted(Object.entries(PERSONAS), ([, entry]) => entry.weight)[0];
  const build = persona === "skiller" ? "skiller" : D.weighted(Object.entries(builds()), ([id, entry]) => (id === "skiller" ? 0 : entry.weight ?? 1))[0];
  const tier = D.weighted(TIERS, (entry) => entry.weight);
  const profile = {
    name: makeName(taken), persona, build, tier: tier.id, mode: Math.random() < 0.05 ? "ironman" : "normal",
    xp: {}, items: {}, quests: [], qp: 0, doing: null, lastAt: 0, lastPlace: null,
    record: { kills: 0, deaths: 0, bossKills: {}, games: {}, quests: 0, jobs: 0 }, feed: [],
  };
  for (const skill of D.SKILLS) {
    const [low, high] = tier.levels;
    let level = Math.round(low + Math.random() * (high - low));
    if (skill === "hitpoints") level = Math.max(10, level);
    level = Math.min(level, capOf(profile, skill));
    if (peaceful(profile) && D.COMBAT_SKILLS.includes(skill)) level = skill === "hitpoints" ? 10 : 1;
    profile.xp[skill] = D.xpFor(level) + Math.floor(Math.random() * Math.min(100, level >= 99 ? 100 : D.xpFor(level + 1) - D.xpFor(level)));
  }
  const coins = Math.floor(5_000 * 2 ** (TIERS.indexOf(tier) * 2) * (0.5 + Math.random()));
  profile.items[D.COINS()] = coins;
  return profile;
}

function createRoster(size) {
  const taken = new Set();
  return { version: VERSION, createdAt: Date.now(), bots: Array.from({ length: size }, () => newProfile(taken)) };
}

/** Grows (never shrinks) a roster to `size`. */
function grow(roster, size) {
  const taken = new Set(roster.bots.map((profile) => profile.name.toLowerCase()));
  while (roster.bots.length < size) roster.bots.push(newProfile(taken));
  return roster;
}

function load(file, size) {
  try {
    const roster = JSON.parse(fs.readFileSync(file, "utf8"));
    if (roster?.version === VERSION && Array.isArray(roster.bots)) return grow(roster, size);
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`[LivingWorld] could not read ${file}: ${error.message}; starting a new roster`);
  }
  return createRoster(size);
}

/** Written beside, then renamed over: a crash never leaves half a roster. */
function save(file, roster) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(roster));
  fs.renameSync(temporary, file);
}

module.exports = { PERSONAS, TIERS, createRoster, grow, load, save, newProfile, capOf, peaceful, builds, makeName };
