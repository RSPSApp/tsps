"use strict";

// Angel looks out of the window (transcript action X-ThUD): Rimmington with its lanterns smashed, nobody trick-or-treating
// and a puddle where each adult was sick. What it shows is the Wiki's; the camera and timing are this server's.
const { createQuestScenes, standsIn } = require("../../quests/QuestScenes");
const { cutscene } = require("./data/halloween-2026-scene.json");
const { objects } = require("./data/halloween-2026-archive.json");
const Scene = require("./Scene.AllTrickNoTreats");
const NAME = "halloween-2026-window", PUDDLE = "hw26_vomit_puddle";
const FADE_TICKS = 2;
let Scenes = null, core = null;
const playing = new Map();

function init(api) {
  core = api.core;
  Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: "halloween-2026:cutscene-exit" });
}
/** Plays the scene, then puts the player back where they stood and runs `after`; false when it cannot start. */
function start(player, after) {
  if (!Scenes || !Scene.active() || playing.has(player)) return false;
  const at = player.getLocation(), exit = [at.getX(), at.getY(), at.getZ()];
  playing.set(player, { after, exit, finished: false, inside: false });
  Scenes.controls(player, true, true);
  Scenes.fade(player, true);
  Scenes.later(player, FADE_TICKS, () => play(player, exit));
  return true;
}
function play(player, exit) {
  // Someone who died while the screen faded is at their respawn, or on the way there.
  if (!Scene.active() || player.getHitpoints() <= 0 || !player.getLocation().equals(new core.Location(...exit))) return stop({ player });
  const { sourceChunk, size, bounds, views, puddles } = cutscene;
  const scene = Scenes.open(player, NAME, [bounds], { beforeEnd }, { instance: { sourceChunk, size }, at: cutscene.player, exit });
  Scenes.controls(player, true, true);
  const locId = symbol => core.CacheDefinitions.getLocId(symbol);
  // The copy has the square's scenery alone. The lanterns show as this player left them: smashed.
  for (const { symbol, x, y, shape: type, rotation: face } of objects) Scenes.loc(scene, { id: locId(symbol), x, y, type, face });
  for (const [x, y] of puddles) Scenes.loc(scene, { id: locId(PUDDLE), x, y });
  let ticks = 0;
  for (const view of views) {
    if (ticks === 0) look(player, view);
    else Scenes.later(scene, ticks, () => look(player, view));
    ticks += view.ticks;
  }
  Scenes.fade(player, false);
  Scenes.later(scene, ticks, () => Scenes.fade(player, true));
  Scenes.later(scene, ticks + FADE_TICKS, () => finish(player));
}
function look(player, view) { Scenes.camera(player, view.from, view.lookAt); }
function finish(player) {
  const record = playing.get(player);
  if (!record) return;
  record.finished = true;
  if (Scenes.get(player)) Scenes.end(player, false);
  else { Scenes.controls(player, false); ended(player); }
}
/** Only a player still in the scene is put back: one who died in it stays at their respawn. */
function beforeEnd(player, scene) {
  const record = playing.get(player);
  if (record) record.inside = standsIn(scene.area ?? scene.leftArea, player);
}
/** Runs however the scene goes: its own end, a logout, a death, or the event closing. */
function ended(player, _scene, logout = false) {
  const record = playing.get(player);
  if (!record) return;
  playing.delete(player);
  if (logout || !player.isRegistered()) return;
  if (record.inside) player.moveTo(new core.Location(...record.exit));
  Scenes.fade(player, false);
  if (record.finished) record.after();
}
function cancelAll() { for (const player of [...playing.keys()]) stop({ player }); }
/** Ends the scene early without what follows it; a logout is saved where the player stood before it. */
function stop({ player }, logout = false) {
  if (!playing.has(player)) return;
  Scenes.cancel(player);
  if (Scenes.get(player)) return Scenes.end(player, logout);
  if (!logout) Scenes.controls(player, false);
  ended(player, null, logout);
}
function active(player) { return playing.has(player); }

module.exports = { init, start, stop, cancelAll, active };
