"use strict";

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
  const rule = CLUE_AREAS[leagueOf(player)];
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
 * The steps the player may be given. A step with no location (a skill challenge, master's three-part step)
 * is always open. When no step is open, all of them are returned so a tier never rolls nothing.
 */
function openSteps(player, steps) {
  const unlocked = unlockedAreas(player) ?? [];
  const allowed = steps.filter(step => open(player, step.location, unlocked));
  return allowed.length ? allowed : steps;
}

/** Whether any of the steps is open to the player: when none is, a league player is refused a new trail. */
function anyOpen(player, steps) {
  const unlocked = unlockedAreas(player) ?? [];
  return steps.some(step => open(player, step.location, unlocked));
}

module.exports = { init, unlockedAreas, open, openSteps, anyOpen };
