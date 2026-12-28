"use strict";

// The steps live makes the player wait for: a box set up or opened behind a one-second fade, and the two ticks the
// magic dust takes. The player is held meanwhile, and one who leaves early still has the step done.
const { createQuestScenes, holdSceneClicks } = require("../../quests/QuestScenes");
const { pause: { ticks: TICKS } } = require("./data/christmas-2026-scene.json");
const MINIMAP_STATE_VARBIT = 6719, MINIMAP_BLACK = 2;
let Scenes = null;
const waiting = new Map();

function init(api) {
  Scenes = createQuestScenes(api);
  holdSceneClicks(api, active, player => stop({ player }));
}
function hold(player, step) {
  waiting.set(player, step);
  player.getMovementQueue().reset().setBlockMovement(true);
}
function release(player) {
  waiting.delete(player);
  player.getMovementQueue().setBlockMovement(false);
}
function minimap(player, black) { player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, black ? MINIMAP_BLACK : 0); }

/**
 * Fades the screen out, does the step while it is dark and fades back in, then runs `after`. `blackMinimap` darkens the
 * minimap with it, as setting up decorations does and opening the presents does not. False while another step is running.
 */
function fade(player, { step, after, blackMinimap = false }) {
  if (waiting.has(player)) return false;
  hold(player, { step, faded: true, blackMinimap });
  Scenes.fade(player, true);
  if (blackMinimap) Scenes.later(player, TICKS.minimap, () => minimap(player, true));
  Scenes.later(player, TICKS.step, () => {
    settle(player);
    if (blackMinimap) minimap(player, false);
    Scenes.fade(player, false);
  });
  Scenes.later(player, TICKS.after, () => { release(player); after(); });
  return true;
}
/** Holds the player for as long as the step takes, then does it and runs `after`. */
function wait(player, { step, after = () => {} }) {
  if (waiting.has(player)) return false;
  hold(player, { step });
  Scenes.later(player, TICKS.step, () => { settle(player); release(player); after(); });
  return true;
}
/** Does the held step, once. */
function settle(player) {
  const held = waiting.get(player), { step } = held;
  held.step = null;
  step?.();
}
/** A logout, a death or the event closing: the step is done now, and nothing follows it. */
function stop({ player }) {
  const held = waiting.get(player);
  if (!held) return;
  Scenes.cancel(player);
  settle(player);
  release(player);
  if (held.blackMinimap) minimap(player, false);
  if (held.faded) Scenes.closeFade(player);
}
function cancelAll() { for (const player of [...waiting.keys()]) stop({ player }); }
function active(player) { return waiting.has(player); }

module.exports = { STEP_TICKS: TICKS.step, init, fade, wait, stop, cancelAll, active };
