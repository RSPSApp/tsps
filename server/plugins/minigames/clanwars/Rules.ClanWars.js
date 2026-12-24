/**
 * The terms two captains agree on, each kept under the name and values of its clanwars_* varbit and described by the
 * enum the setup screen itself reads. What a battle starts out offering is not recorded: like the unset varbits,
 * everything is allowed, on Plateau, to the last team standing.
 */
const C = require("./Common.ClanWars");

const OFFERED_RULES = Object.freeze({
  wincondition: 0, arena: 1, melee: 0, ranged: 0, magic: 0, prayer: 0, food: 0, drinks: 0, specialattacks: 0,
  stragglers: 0, freezing: 0, pjtimer: 0, tots: 0, singlespells: 0, leavingcc: 0, rejoiningdelay: 0, playercap: 0, vls: 0,
});
const LAST_TEAM_STANDING = 0;
/** Enum 2340. Unlimited is still at most 100 a side (Wiki). */
const TEAM_CAPS = Object.freeze([100, 1, 5, 10, 15, 20, 50, 100]);
// What each objective plays to, by win condition: enums 376 (kills), 377 (hill), 1120 (skull) and 1119 (minutes).
const KILL_TARGETS = Object.freeze({ 1: 25, 2: 50, 3: 100, 4: 200, 5: 500, 6: 1000, 7: 5000, 8: 10000 });
const HILL_TARGETS = Object.freeze({ 9: 80, 10: 250, 11: 750, 12: 1500, 13: 2500, 14: 4000, 15: 6000 });
const TIME_LIMIT_MINUTES = Object.freeze({ 16: 5, 17: 10, 18: 20, 19: 60, 20: 120 });
const SKULL_TARGETS = Object.freeze({ 21: 100, 22: 300, 23: 500 });
const MODES = 24;
const TICKS_PER_MINUTE = 100;
/** Enum 928: a team this small has lost. */
const STRAGGLER_LIMITS = Object.freeze([0, 5]);
/** Every term's values, as its enum lists them. */
const CHOICES = Object.freeze({
  wincondition: MODES, arena: 14, playercap: TEAM_CAPS.length, stragglers: STRAGGLER_LIMITS.length,
  melee: 2, ranged: 2, magic: 5, prayer: 3, food: 2, drinks: 2, specialattacks: 3, leavingcc: 2, rejoiningdelay: 2,
  freezing: 2, pjtimer: 2, singlespells: 2, tots: 2, vls: 2,
});
/** The setup screen's Miscellaneous ticks, top to bottom, with their labels' keys in enum 934 (enum 931). */
const TOGGLES = Object.freeze({ freezing: 17, pjtimer: 18, singlespells: 20, tots: 19, vls: 31 });
const DROPDOWNS = Object.freeze(["melee", "ranged", "magic", "food", "drinks", "prayer", "specialattacks",
  "leavingcc", "rejoiningdelay", "playercap"]);
/** Enum 935: Ghastly Swamp, Northleach Quell, Gridlock and Ethereal. */
const MEMBERS_ARENAS = Object.freeze([7, 8, 9, 10]);
/** The enum that describes each term's values on the setup screen; the confirmation reads the same lines. */
const DESCRIPTIONS = Object.freeze({ arena: 930, wincondition: 375, playercap: 2341, stragglers: 928, melee: 914,
  ranged: 916, magic: 918, specialattacks: 926, prayer: 920, food: 922, drinks: 924, leavingcc: 2337, rejoiningdelay: 2339 });
const TOGGLE_LABELS = 934;
const RULE_KEYS = Object.freeze(Object.keys(OFFERED_RULES));

/** A whole, well-formed set of terms. Terms that contradict each other are `conflict`'s. */
function validate(rules) {
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) return false;
  const prototype = Object.getPrototypeOf(rules);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const keys = Reflect.ownKeys(rules);
  if (keys.length !== RULE_KEYS.length || keys.some((key) => !RULE_KEYS.includes(key))) return false;
  for (const key of RULE_KEYS) {
    const value = Object.getOwnPropertyDescriptor(rules, key)?.value;
    if (!Number.isInteger(value) || value < 0 || value >= CHOICES[key]) return false;
  }
  // Which other mode Ignore 5 would mean anything in is not recorded: joining stays open in all of them.
  return rules.stragglers === 0 || rules.wincondition === LAST_TEAM_STANDING;
}

/** Why the setup screen won't take these terms: script 590's own checks and lines. Null when they can be fought by. */
function conflict(rules) {
  const { melee, ranged, magic, tots, freezing, vls, arena } = rules;
  if (melee === 1 && ranged === 1 && magic === 4) return "If you turn off all forms of combat, your battle will be mighty peculiar.";
  if (melee === 1 && ranged === 1 && magic === 3) return "You can't have a proper battle with only the Bind, Snare and Entangle spells.";
  if (magic >= 3 && tots === 1) return "Powered Staves are enabled against players, yet their spells are forbidden by the Magic restrictions.";
  if (freezing === 1 && magic === 3) return "It seems odd to restrict Magic to just the binding spells when you've disabled their binding effects.";
  if (melee === 1 && vls === 1) return "Vesta's Blighted Longsword is enabled, yet Melee is restricted.";
  if (MEMBERS_ARENAS.includes(arena) && !C.core.WorldDefinition.isMembersWorld()) return "That's a members-only arena.";
  return null;
}

function create(playercap = 0, wincondition = 0) {
  const rules = { ...OFFERED_RULES, playercap, wincondition };
  return validate(rules) ? rules : null;
}

function teamCap(rules) { return TEAM_CAPS[rules.playercap]; }
function killTarget(rules) { return KILL_TARGETS[rules.wincondition] ?? 0; }
function hillTarget(rules) { return HILL_TARGETS[rules.wincondition] ?? 0; }
function skullTarget(rules) { return SKULL_TARGETS[rules.wincondition] ?? 0; }
function timeLimitTicks(rules) { return (TIME_LIMIT_MINUTES[rules.wincondition] ?? 0) * TICKS_PER_MINUTE; }
/** Enum 375: only Last Team Standing keeps the defeated out. */
function respawns(rules) { return rules.wincondition !== LAST_TEAM_STANDING; }

function text(enumId, value) { return C.core.CacheDefinitions.getEnumValues(enumId)?.get(value) ?? ""; }
/** What the setup screen says about a term as it is set. */
function describe(rules, key) { return text(DESCRIPTIONS[key], rules[key]); }

/** The confirmation: every term in the setup screen's own words. The last line, and the order, are ours. */
function summary(rules) {
  if (!validate(rules)) return null;
  const skipped = respawns(rules) ? "stragglers" : "rejoiningdelay";
  const ticked = Object.keys(TOGGLES).filter((key) => rules[key] === 1).map((key) => text(TOGGLE_LABELS, TOGGLES[key]));
  return [
    ...Object.keys(DESCRIPTIONS).filter((key) => key !== skipped).map((key) => describe(rules, key)),
    ...ticked,
    "Death is safe: you keep your items. Food, ammunition, runes and charges you use are not given back.",
  ].join("<br>");
}

module.exports = { OFFERED_RULES, CHOICES, TOGGLES, DROPDOWNS, MODES, STRAGGLER_LIMITS, TEAM_CAPS, KILL_TARGETS, HILL_TARGETS,
  TIME_LIMIT_MINUTES, SKULL_TARGETS, MEMBERS_ARENAS, validate, conflict, create, teamCap, killTarget, hillTarget, skullTarget,
  timeLimitTicks, respawns, describe, summary };
