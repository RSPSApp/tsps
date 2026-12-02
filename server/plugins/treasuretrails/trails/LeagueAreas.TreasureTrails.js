"use strict";

/**
 * The league clue rule, for every clue tier (Wiki: Demonic Pacts League/Relics, Trailblazer Reloaded League):
 * a clue step is only given within the areas the player has unlocked. A square in a locked area is refused.
 * A square no area names, or a player on no league, is always open: `league:area-at` answers null for them.
 * Plugins ask through `league:areas` and `league:area-at`; this module only reads those answers.
 */

let api = null;

function init(pluginApi) {
  api = pluginApi;
}

/** The areas the player has unlocked, or null when the player is not on a league. */
function unlockedAreas(player) {
  if (!player || !api?.emitCustomEvent) return null;
  const areas = { player };
  api.emitCustomEvent("league:areas", areas);
  return areas.unlocked ?? [];
}

/** Whether `player` may be given a step at `location`, given the areas they have unlocked. */
function open(player, location, unlocked) {
  if (!player || !location || !api?.emitCustomEvent) return true;
  const at = { x: location.x, y: location.y, player };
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

module.exports = { init, unlockedAreas, open, openSteps };
