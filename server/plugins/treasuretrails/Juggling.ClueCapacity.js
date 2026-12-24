"use strict";

// Clue juggling. A clue scroll, challenge scroll or Mimic the player drops stays theirs on the floor for 61 minutes.
// Live: rsprox 91 (beginner, ticks 14074, 14319, 14356) and 1768 (master, tick 12943) drop clues as
// `despawn=6100, ownership=self, neverturnpublic=true`; a re-sent stack counts down to the same tick. Update
// "Miscellaneous Quality of Life Changes" (6 March 2024): player-dropped clues last an hour, not two minutes; NPC
// drops unchanged. Wiki "Guide:Clue Juggling": challenge scrolls and Mimics too, and "Logging out pauses the timer".
//
// The steps done are the tier's. A new clue sets them back to 0, the clues on the floor too: a normal-world recording
// (rev 243, 17 December 2026) has an elite clue at "1 step" (tick 241) dropped (251), a scroll box opened (253), and
// both the new clue (264) and the first one, picked up again (276), at "0 steps". Wiki "Guide:Clue Juggling" says the
// same, that a step counts for the clue on the floor as well, and that a reward sets the floor's clues back to 0.
const JUGGLE_DESPAWN_TICKS = 6100;
const JUGGLED = /^(Clue scroll|Challenge scroll) \((beginner|easy|medium|hard|elite|master)\)$/;
const TIERS = Object.freeze(["beginner", "easy", "medium", "hard", "elite", "master"]);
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

/** The tier's started clues on the floor stand at `count` steps, short of their own last one. */
function setFloorSteps(player, tier, count) {
  if (!player || !TIERS.includes(tier)) return;
  for (const stack of core.ItemOnGroundManager.ownedBy(player.getUsername())) {
    const item = stack.getItem();
    const state = clueTier(item.getId()) === tier ? item.getMetaValue(trailMeta(tier)) : null;
    if (!state || !Number.isInteger(state.length) || !Number.isInteger(state.completed)) continue;
    item.setMetaValue(trailMeta(tier), { ...state, completed: Math.min(count, state.length - 1) });
  }
}

function trailStarted({ player, tier }) { setFloorSteps(player, tier, 0); }
function stepDone({ player, tier, completed, casket }) { setFloorSteps(player, tier, casket ? 0 : completed); }

function attach(pluginApi) {
  api = pluginApi; core = api.core;
  api.onItemDropPolicy(dropPolicy);
  api.onPlayerLogout(pause);
  api.onPlayerLogin(resume);
  api.onCustomEvent("treasure-trails:trail-started", trailStarted);
  api.onCustomEvent("treasure-trails:step-done", stepDone);
}

module.exports = { attach, JUGGLE_DESPAWN_TICKS };
