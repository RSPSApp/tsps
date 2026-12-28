"use strict";

const Withheld = require("./Withheld.TreasureTrails");

/**
 * The league clue rule, for every clue tier (Wiki: Demonic Pacts League/Relics, Trailblazer Reloaded League):
 * a clue step is only given within the areas the player has unlocked. A square in a locked area is refused.
 * A square no area names, or a player on no league, is always open: `league:area-at` answers null for them.
 * Plugins ask through `league:areas` and `league:area-at`; this module only reads those answers.
 */

let api = null;

/**
 * Leagues whose clue steps are limited to some areas whatever the player has unlocked (Wiki: Twisted League,
 * "All Treasure Trails clues obtained only have steps that can be completed within Kourend and Kebos").
 * Keyed by league type; `areas` are area keys (league:area-at with `base`).
 */
const CLUE_AREAS = require("./data/league-clue-areas.json");

/** Map squares ((x << 8) | y) only Sailing reaches: no league has Sailing, so no league player gets a step there. */
const SAILING_SQUARES = new Set(CLUE_AREAS.sailing.squares.map(([x, y]) => (x << 8) | y));

/** Step key -> its own league rule (stepRuleMet). */
const STEP_RULES = CLUE_AREAS.steps;

function init(pluginApi) {
  api = pluginApi;
}

/** The player's league type (league:profile), or null on a main world or for a player on no league. */
function leagueOf(player) {
  if (!player || !api?.emitCustomEvent) return null;
  const query = { player, league: null };
  api.emitCustomEvent("league:profile", query);
  return query.league ?? null;
}

/** The areas the player has unlocked, or null when the league's rules don't apply to them. */
function unlockedAreas(player) {
  if (!player || !api?.emitCustomEvent) return null;
  const areas = { player };
  api.emitCustomEvent("league:areas", areas);
  return areas.unlocked ?? [];
}

/** Whether `player` may be given a step at `location`, given the areas they have unlocked. */
function open(player, location, unlocked) {
  if (!player || !location || !api?.emitCustomEvent) return true;
  const xy = { x: location.x, y: location.y };
  const league = leagueOf(player);
  if (league != null && SAILING_SQUARES.has(((xy.x >> 6) << 8) | (xy.y >> 6))) return false;
  const rule = CLUE_AREAS[league];
  if (rule) {
    const base = { ...xy, base: true };
    api.emitCustomEvent("league:area-at", base);
    return rule.areas.includes(base.key);
  }
  const at = { ...xy, player };
  api.emitCustomEvent("league:area-at", at);
  return at.area == null || (unlocked ?? []).includes(at.area);
}

/**
 * Whether `player` may be given `step`. A kill step (an elite cryptic: "kill a ...") has no tile of its own:
 * it is open when one of its NPCs' world spawns (`sites`, set by the runtime) is, and open everywhere when the
 * NPCs are spawned only by their content.
 */
function stepOpen(player, step, unlocked = unlockedAreas(player)) {
  if (!stepRuleMet(player, step)) return false;
  if (step?.sites?.length) return step.sites.some(site => open(player, site, unlocked));
  return open(player, step?.location, unlocked);
}

/** Whether the player's league never gives this kind of step (league-clue-areas.json `excludedKinds`). */
function kindExcluded(player, step) {
  const kinds = CLUE_AREAS.excludedKinds[leagueOf(player)]?.kinds;
  if (!kinds) return false;
  // Sherlock: his scroll, or master's skill challenge (the targetless one is the three-part step, not his).
  return (kinds.includes("falo") && step?.falo === true)
    || (kinds.includes("music") && step?.family === "music")
    || (kinds.includes("sherlock") && (!!step?.skill || (step?.family === "skillchallenge" && step?.target !== "none")));
}

/**
 * A step's own league rule (league-clue-areas.json `steps`), on top of where it is: live gates some steps by
 * the areas their items or route need, step by step ("Equip Iban's Staff will now only appear if you have
 * Tirannwn, Kandarin and Morytania areas unlocked"). `never` refuses it, `all` needs every area key, `any` one
 * of them. The same whatever relics the player chose.
 */
function stepRuleMet(player, step) {
  if (player && api?.emitCustomEvent && kindExcluded(player, step)) return false;
  const rule = STEP_RULES[step?.key];
  if (!rule || !player || !api?.emitCustomEvent) return true;
  const league = leagueOf(player);
  if (league == null || !rule.leagues.includes(league)) return true;
  if (rule.never) return false;
  const query = { player };
  api.emitCustomEvent("league:areas", query);
  const keys = query.unlockedKeys ?? [];
  return (rule.all ?? []).every(key => keys.includes(key)) && (!rule.any || rule.any.some(key => keys.includes(key)));
}

/**
 * The steps the player may be given: those live doesn't keep from them (Withheld.TreasureTrails.js), in the
 * areas they have unlocked. A step with no location (a skill challenge, master's three-part step) is open in
 * every area. When no step is open, the areas are ignored so a tier never rolls nothing.
 */
function openSteps(player, steps) {
  const unlocked = unlockedAreas(player) ?? [];
  const given = steps.filter(step => !Withheld.withheld(api, player, step));
  const allowed = given.filter(step => stepOpen(player, step, unlocked));
  return allowed.length ? allowed : given;
}

/** Whether any of the steps is open to the player: when none is, a league player is refused a new trail. */
function anyOpen(player, steps) {
  const unlocked = unlockedAreas(player) ?? [];
  return steps.some(step => stepOpen(player, step, unlocked));
}

module.exports = { init, unlockedAreas, open, stepOpen, stepRuleMet, openSteps, anyOpen };
