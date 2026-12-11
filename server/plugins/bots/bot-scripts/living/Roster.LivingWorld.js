"use strict";

// The Living World's people. A profile is a whole account as the Living World's jobs know it: its levels
// (xp by skill), its bank (items by id), its quests, its personality and build, and what it is doing now.
// It is not a file: a living_world bot is a saved player (its levels, bank and quests are the player's
// own, saved with it), and what is only the Living World's (persona, build, doing, record, feed...) is
// one persisted player attribute. `profileOf` reads the profile from the two, `extrasOf` and
// `accountSetup` write it back.
//
//   { name, persona, build, mode, xp: { skill: xp }, items: { id: amount }, quests: [keys], qp,
//     doing: { kind, key, label, left (minutes), at: [x, y, z], ... } | null, lastAt, lastPlace,
//     record: { kills, deaths, bossKills: { key: n }, games: { key: n }, quests, jobs }, feed: [lines] }

const D = require("./Data.LivingWorld");

/** The player attribute that holds what is only the Living World's about an account. */
const PROFILE_ATTRIBUTE = "living-world:profile";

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

function newProfile(taken, wanted = "any") {
  const persona = wanted !== "any" && PERSONAS[wanted] ? wanted : D.weighted(Object.entries(PERSONAS), ([, entry]) => entry.weight)[0];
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

/** What is only the Living World's about a profile (the rest is the player's own). */
function extrasOf(profile) {
  const { name: _name, xp: _xp, items: _items, ...extras } = profile;
  return JSON.parse(JSON.stringify(extras));
}

/** The profile of a logged-in account: its extras with the player's levels and bank/pack as they are now. */
function profileOf(name, extras, xp, items) {
  return { ...JSON.parse(JSON.stringify(extras ?? {})), name, xp, items };
}

/** The account setup that gives (or, after a paper catch-up, updates) a profile: levels, bank, quests, its extras. */
function accountSetup(profile) {
  const skills = Object.fromEntries(D.SKILLS.map((skill) => [skill, { xp: Math.floor(Number(profile.xp[skill]) || 0) }]));
  const bank = Object.entries(profile.items).map(([id, amount]) => ({ item: Number(id), amount })).filter((entry) => entry.amount > 0).slice(0, 400);
  return {
    skills, bank, quests: Object.fromEntries((profile.quests ?? []).map((key) => [key, "complete"])), runEnergy: 100, replace: ["bank", "inventory"],
    attributes: { [PROFILE_ATTRIBUTE]: extrasOf(profile), "bots:traits": { persona: profile.persona } },
  };
}

module.exports = { PERSONAS, TIERS, PROFILE_ATTRIBUTE, newProfile, extrasOf, profileOf, accountSetup, capOf, peaceful, builds, makeName };
