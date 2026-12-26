"use strict";

// The plan's kit draws for the minigames' PvP bots (a plan row's `pvpKit: { game, ... }`): each game's tier, level band,
// style mix and gear rules, which the old minigame scripts drew themselves at login. The bot's script is handed what was
// drawn (`fighter: { profile, kit }`) and plays it; it never draws a kit.

const GEAR = require("./data/bounty-hunter-gear.json");
const { pickTierKit, TIER_BANDS, TIER_PROFILE_IDS } = require("./TierLoadouts.PlanPvp");
const { kitCombatLevel } = require("./Kits.PlanPvp");
const { getPvpProfile } = require("./Profiles.PlanPvp");
const { data, once } = require("./World.PlanPvp");

const TIERS = ["novice", "intermediate", "veteran"];
const BH_BANDS = { "32-80": "novice", "81-100": "intermediate", "101-110": "veteran", "111-120": "veteran", "121-126": "veteran" };
const BH_STYLE_WEIGHTS = { melee: 45, range: 30, hybrid: 25 };
const PC_LANDERS = {
  novice: { tier: "novice", band: { min: 40, max: 80 } },
  intermediate: { tier: "intermediate", band: { min: 70, max: 100 } },
  veteran: { tier: "veteran", band: { min: 100, max: 126 } },
};
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function weightedStyle() {
  let roll = Math.random() * Object.values(BH_STYLE_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  for (const [style, weight] of Object.entries(BH_STYLE_WEIGHTS)) if ((roll -= weight) < 0) return style;
  return "melee";
}

/** A tier's kit (the old assignTierKit): `build` prefers a style within the band, `style` keeps one. */
function tierKit({ tier, band = null, build = null, style = null, profileId = null, index = 0 }) {
  const profile = profileId ?? TIER_PROFILE_IDS[tier];
  const levels = band ?? TIER_BANDS[tier];
  let kit = pickTierKit(tier, { index, style: build ?? style, band: levels, profileId: profile, excludeF2p: true });
  const level = kit && kitCombatLevel(kit, getPvpProfile(profile));
  if (build && !(level >= levels.min && level <= levels.max)) kit = pickTierKit(tier, { index, style, band: levels, profileId: profile, excludeF2p: true });
  return kit ? { kit: kit.id, profile, band: levels } : null;
}

const GEAR_SOMETIMES = 0.25; // ours: how many kits take the versions a kit doesn't always get
const GEAR_NAMES = once(() => new Map(Object.keys({ ...GEAR.always, ...GEAR.sometimes }).map((name) => [data().items[name], name])));

/**
 * The crater's gear: a kit's items swapped for Bounty Hunter versions the bot can wear (data/bounty-hunter-gear.json). One
 * draw picks for the whole kit, so armour that comes in more than one set matches.
 */
function bountyHunterGear(kit) {
  const { item, items, slots, canWearWithStats } = data();
  const twoHanded = (id) => item(id)?.twoHanded === true;
  const [draw, others] = [Math.random(), Math.random() < GEAR_SOMETIMES];
  const ammunition = {};
  // The default plan adds coffer coins after the kit fills spare slots with food.
  kit.inventory = (kit.inventory ?? []).slice(0, 27);
  kit.equipment ??= [];
  const shield = kit.equipment.some((entry) => item(entry.id)?.equipSlot === slots.shield);
  const version = (entry, names = []) => {
    const fitting = names.filter((name) => canWearWithStats(kit.stats, items[name]) &&
      !(shield && twoHanded(items[name]) && !twoHanded(entry.id)));
    return fitting[Math.floor(draw * fitting.length)];
  };
  const swap = (entry) => {
    const from = GEAR_NAMES().get(entry.id);
    const to = from && (version(entry, GEAR.always[from]) ?? (others ? version(entry, GEAR.sometimes[from]) : null));
    Object.assign(ammunition, GEAR.ammunition[to]);
    return to ? { ...entry, id: items[to] } : entry;
  };
  const load = (entry) => {
    const to = Object.keys(ammunition).find((from) => items[from] === entry.id);
    return to ? { ...entry, id: items[ammunition[to]] } : entry;
  };
  const [equipment, inventory] = [kit.equipment.map(swap), kit.inventory.map(swap)];
  kit.equipment = equipment.map(load);
  kit.inventory = inventory.map(load);
}

const noFood = (kit) => { kit.inventory = (kit.inventory ?? []).filter((entry) => !data().isFood(entry?.id)); };
const noConsumables = (kit) => {
  kit.inventory = (kit.inventory ?? []).filter((entry) => {
    const actions = data().item(entry?.id)?.actions ?? [];
    return !(actions.includes("Eat") || actions.includes("Drink") || data().isFood(entry?.id));
  });
};

/** The Fight Pit and Clan Wars are fought in one's own gear, food and all. */
function ownGear(given) {
  const chosen = tierKit({ tier: TIERS.includes(given.tier) ? given.tier : pick(TIERS), index: Number.isFinite(given.index) ? given.index : 0 });
  return chosen && { draw: { kit: chosen.kit, profile: chosen.profile, band: chosen.band }, adjust: null };
}

/** Each game's draw from its script's parameters: `{ draw, adjust }` for Loadout.drawSetup, or null. */
const GAMES = {
  bounty_hunter(given) {
    const band = given.band && BH_BANDS[given.band] ? given.band : pick(Object.keys(BH_BANDS));
    const [min, max] = band.split("-").map(Number);
    const elite = given.profile === "elite" || (given.profile == null && min >= 111 && Math.random() < 0.5);
    const chosen = tierKit({ tier: BH_BANDS[band], band: { min, max }, build: given.style ?? weightedStyle(), profileId: elite ? "elite" : null, index: Number.isFinite(given.index) ? given.index : 0 });
    return chosen && { draw: { kit: chosen.kit, profile: chosen.profile, band: chosen.band, emptySlots: ["cape"] }, adjust: bountyHunterGear, fighter: { smiteOnly: true } };
  },
  castle_wars(given) {
    const chosen = tierKit({ tier: TIERS.includes(given.tier) ? given.tier : pick(TIERS) });
    return chosen && { draw: { kit: chosen.kit, profile: chosen.profile, band: chosen.band, emptySlots: ["cape", "head"] }, adjust: noFood };
  },
  fight_pit: ownGear,
  clan_wars: ownGear,
  soul_wars(given) {
    const chosen = tierKit({ tier: TIERS.includes(given.tier) ? given.tier : pick(TIERS) });
    return chosen && { draw: { kit: chosen.kit, profile: chosen.profile, band: chosen.band, emptySlots: ["cape"] }, adjust: noConsumables };
  },
  pest_control(given) {
    const lander = PC_LANDERS[given.lander] ?? PC_LANDERS.novice;
    const chosen = tierKit({ tier: lander.tier, band: lander.band });
    return chosen && { draw: { kit: chosen.kit, profile: chosen.profile, band: chosen.band, emptySlots: ["cape"] }, adjust: null };
  },
};

module.exports = { GAMES, TIERS, BH_BANDS, weightedStyle, bountyHunterGear };
