"use strict";

// Clue juggling. A clue scroll, challenge scroll or Mimic the player drops stays theirs on the floor for 61 minutes.
// Live: rsprox 91 (beginner, ticks 14074, 14319, 14356) and 1768 (master, tick 12943) drop clues as
// `despawn=6100, ownership=self, neverturnpublic=true`; a re-sent stack counts down to the same tick. Update
// "Miscellaneous Quality of Life Changes" (6 March 2024): player-dropped clues last an hour, not two minutes; NPC
// drops unchanged. Wiki "Guide:Clue Juggling": challenge scrolls and Mimics too, and "Logging out pauses the timer".
//
// The steps done are the tier's, shared by every clue of it: rsprox 91 (Leagues V) tick 14364, a beginner clue just out
// of a scroll box reads "You have completed 2 steps", the two done on the clue dropped the tick before, and gives its
// casket one step later. So a step moves the clues on the floor too, a new clue starts at the count (opening a box
// does not reset it, as the Wiki guide says it does), and a casket sets every clue of the tier back to 0 (the guide).
const JUGGLE_DESPAWN_TICKS = 6100;
const JUGGLED = /^(Clue scroll|Challenge scroll) \((beginner|easy|medium|hard|elite|master)\)$/;
const TIERS = Object.freeze(["beginner", "easy", "medium", "hard", "elite", "master"]);
/** The steps done on the tier's trail. */
const stepCountAttribute = tier => `treasure-trails:${tier}-step-count`;
const trailMeta = tier => `treasure-trails:${tier}`;
let api, core;
const kinds = new Map();

function juggled(id) {
  if (!kinds.has(id)) kinds.set(id, id === core.ItemIdentifiers.MIMIC || JUGGLED.test(core.ItemDefinition.forId(id)?.getName() ?? ""));
  return kinds.get(id);
}

function clueTier(id) {
  return /^Clue scroll \((\w+)\)$/.exec(core.ItemDefinition.forId(id)?.getName() ?? "")?.[1] ?? null;
}

function dropPolicy(event) {
  if (juggled(event.itemId)) event.ground = { ...event.ground, goesGlobal: false, despawnDelay: JUGGLE_DESPAWN_TICKS };
}

/** The player's own juggled stacks on the floor. */
function onFloor(player) {
  return core.ItemOnGroundManager.ownedBy(player.getUsername()).filter(stack => !stack.getgoesGlobal()
    && stack.getDespawnDelay() === JUGGLE_DESPAWN_TICKS && juggled(stack.getItem().getId()));
}

function pause({ player }) { onFloor(player).forEach(stack => stack.setAgingPaused(true)); }
function resume({ player }) { onFloor(player).forEach(stack => stack.setAgingPaused(false)); }

function stepCount(request) {
  if (!request?.player || !TIERS.includes(request.tier)) return;
  request.count = Math.max(0, Number(request.player.getAttribute(stepCountAttribute(request.tier))) || 0);
}

/** The count moves with the step; each of the tier's started clues on the floor follows it, short of its own last step. */
function stepDone({ player, tier, completed, casket }) {
  if (!player || !TIERS.includes(tier)) return;
  const count = casket ? 0 : Math.max(0, completed);
  player.setAttribute(stepCountAttribute(tier), count);
  for (const stack of core.ItemOnGroundManager.ownedBy(player.getUsername())) {
    const item = stack.getItem();
    const state = clueTier(item.getId()) === tier ? item.getMetaValue(trailMeta(tier)) : null;
    if (!state || !Number.isInteger(state.length) || !Number.isInteger(state.completed)) continue;
    item.setMetaValue(trailMeta(tier), { ...state, completed: Math.min(count, state.length - 1) });
  }
}

function attach(pluginApi) {
  api = pluginApi; core = api.core;
  for (const tier of TIERS) api.persistAttribute(stepCountAttribute(tier), 0);
  api.onItemDropPolicy(dropPolicy);
  api.onPlayerLogout(pause);
  api.onPlayerLogin(resume);
  api.onCustomEvent("treasure-trails:step-count", stepCount);
  api.onCustomEvent("treasure-trails:step-done", stepDone);
}

module.exports = { attach, JUGGLE_DESPAWN_TICKS, stepCountAttribute, juggled, onFloor, dropPolicy, pause, resume, stepCount, stepDone };
