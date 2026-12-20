"use strict";

// The PvP bots' kits (data/pvp-kits.json): one flat list. A kit is a stat line with the gear and
// supplies that go with it. Its combat level, its style and whether it is free-to-play are read
// from those, so the file says nothing else about it; a hotspot or minigame asks for kits by
// combat band, style and free-to-play, never by name.

const fs = require("fs");
const path = require("path");
const { server, data } = require("./Game.BotScripts");

/** The order of a kit's stat line as the game's combat formula takes it. */
const STAT_NAMES = Object.freeze(["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic"]);

function loadKits() {
  const file = path.join(__dirname, "data", "pvp-kits.json");
  const definitions = JSON.parse(fs.readFileSync(file, "utf8"));
  const combat = definitions?.combat;
  if (!Array.isArray(definitions?.kits) || definitions.kits.length === 0 ||
      !definitions.pools || typeof definitions.pools !== "object" ||
      !Array.isArray(combat?.arrows) || !Array.isArray(combat.bolts) || !Array.isArray(combat.specWeapons) ||
      !combat.specAmmo || typeof combat.specAmmo !== "object" ||
      !combat.specialCases || typeof combat.specialCases !== "object") {
    throw new Error("[pvp kits] missing required definitions");
  }
  const kits = new Map();
  for (const definition of definitions.kits) {
    if (!definition?.id || kits.has(definition.id)) throw new Error("[pvp kits] kit ids must be unique");
    const stats = STAT_NAMES.map((name) => definition.stats?.[name]);
    if (!stats.every((level) => Number.isInteger(level) && level >= 1 && level <= 99)) {
      throw new Error(`[pvp kits] ${definition.id} needs all of ${STAT_NAMES.join(", ")} as levels 1-99`);
    }
    if (!definition.equipment || !Array.isArray(definition.inventory)) {
      throw new Error(`[pvp kits] ${definition.id} needs equipment and inventory`);
    }
    kits.set(definition.id, Object.freeze({ ...definition, stats: Object.freeze(stats) }));
  }
  return { definitions, kits };
}

const { definitions: KIT_DEFINITIONS, kits: KITS } = loadKits();

function listKits() {
  return [...KITS.values()];
}

function getKit(kitId) {
  return KITS.get(kitId) ?? null;
}

/** A kit's main style: one that casts a spell is a hybrid, one whose weapon fires or is thrown is ranged, else melee. */
function kitStyle(kit) {
  if (kit.autocastSpell) return "hybrid";
  return kit.equipment.ammo || typeof kit.equipment.weapon?.amount === "number" ? "range" : "melee";
}

/** Every item key a kit can be given, its pools' and choices' included ("magic_staff" is its magic package's). */
function itemKeys(spec, out = []) {
  if (spec == null) return out;
  if (Array.isArray(spec)) {
    for (const entry of spec) itemKeys(entry, out);
  } else if (typeof spec === "string") {
    if (spec.startsWith("@")) itemKeys(KIT_DEFINITIONS.pools[spec.slice(1)] ?? [], out);
    else if (spec !== "magic_staff") out.push(spec);
  } else {
    itemKeys(spec.choice, out);
    if (spec.pool) itemKeys("@" + spec.pool, out);
    itemKeys(spec.magicStaff, out);
    itemKeys(spec.item, out);
  }
  return out;
}

// Read from the game's item definitions, which are loaded after this module.
const f2pKits = new Map();
/** Free-to-play: the normal spellbook, free spells and only free items. */
function kitIsF2p(kit) {
  if (!f2pKits.has(kit.id)) {
    const keys = itemKeys([Object.values(kit.equipment), kit.inventory, kit.fill]);
    f2pKits.set(kit.id, String(kit.spellbook ?? "NORMAL").toUpperCase() === "NORMAL" &&
      (!kit.magic || kit.magic.type === "f2p") &&
      keys.every((key) => data().item(data().items[key])?.members === false));
  }
  return f2pKits.get(kit.id);
}

/** Whether the kit with this id is free-to-play (false for no kit). */
function isF2pKit(kitId) {
  const kit = getKit(kitId);
  return kit != null && kitIsF2p(kit);
}

/** A free-to-play world only gears bots with free-to-play kits. */
function kitAvailable(kit) {
  return server().client.queries.membersWorld() || kitIsF2p(kit);
}

/** The kit's stat line as a bot of `profile` has it: the novice profile's lower hitpoints. */
function kitStats(kit, profile) {
  const stats = [...kit.stats];
  if ((profile?.confidenceTier ?? 2) <= 1) stats[3] = Math.max(80, stats[3] - 5);
  return stats;
}

function kitCombatLevel(kit, profile) {
  return data().combatLevel(kitStats(kit, profile));
}

/** A kit may name the profiles that can play it (`minimumProfileIds`). */
function kitAllowsProfile(kit, profile) {
  const allowed = kit.minimumProfileIds;
  return !Array.isArray(allowed) || allowed.length === 0 || allowed.includes(profile?.id ?? "standard");
}

/**
 * The kits that fit: on this world; `f2p` true for free-to-play kits only, false for members kits
 * only, null for either; `band` `{ min, max }` of combat level; `style` melee, range or hybrid;
 * `profile` the bot's PvP profile.
 */
function eligibleKits({ f2p = null, band = null, style = null, profile = null } = {}) {
  return listKits().filter((kit) => kitAvailable(kit) &&
    (f2p == null || kitIsF2p(kit) === f2p) &&
    (!style || kitStyle(kit) === style) &&
    kitAllowsProfile(kit, profile) &&
    (!band || (kitCombatLevel(kit, profile) >= band.min && kitCombatLevel(kit, profile) <= band.max)));
}

/** A kit drawn by weight from the ones that fit (eligibleKits), or null when none does. */
function pickKit(options, rng = Math.random) {
  const kits = eligibleKits(options);
  const total = kits.reduce((sum, kit) => sum + Math.max(0, Number(kit.weight ?? 1)), 0);
  if (total <= 0) return kits[0] ?? null;
  let roll = rng() * total;
  for (const kit of kits) {
    roll -= Math.max(0, Number(kit.weight ?? 1));
    if (roll < 0) return kit;
  }
  return kits[kits.length - 1];
}

const VENGEANCE_RUNES = Object.freeze({ ASTRAL_RUNE: 4, EARTH_RUNE: 10, DEATH_RUNE: 2 });

module.exports = {
  VENGEANCE_RUNES,
  KIT_DEFINITIONS,
  STAT_NAMES,
  eligibleKits,
  getKit,
  isF2pKit,
  kitAvailable,
  kitCombatLevel,
  kitIsF2p,
  kitStats,
  kitStyle,
  listKits,
  pickKit,
};
