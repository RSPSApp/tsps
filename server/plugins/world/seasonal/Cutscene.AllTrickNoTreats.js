"use strict";

// Angel looks out of the window (transcript action X-ThUD): Rimmington with its lanterns smashed, nobody trick-or-treating
// and a puddle where an adult was sick. Its shots, places and ticks, counted from the fade, are live's
// (server/docs/halloween-2026-source.md): the player waits out of every view.
const { createQuestScenes, standsIn } = require("../../quests/QuestScenes");
const { cutscene } = require("./data/halloween-2026-scene.json");
const { objects } = require("./data/halloween-2026-archive.json");
const Scene = require("./Scene.AllTrickNoTreats");
const NAME = "halloween-2026-window";
const { ticks: TICKS, views: VIEWS } = cutscene;
let Scenes = null, core = null;
const playing = new Map();

function init(api) {
  core = api.core;
  Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: "halloween-2026:cutscene-exit" });
}
/**
 * Plays the scene, then puts the player back where they stood; false when it cannot start. `script` says the lines:
 * `gone(angel)`, `yeah(angel)`, `hush()` to close one, and `seen()` when the step is done, with the last line.
 */
function start(player, script) {
  if (!Scenes || !Scene.active() || playing.has(player)) return false;
  const at = player.getLocation(), exit = [at.getX(), at.getY(), at.getZ()];
  playing.set(player, { script, exit, inside: false, npcView: player.getNpcViewDistance() });
  Scenes.controls(player, true, true);
  Scenes.fade(player, true);
  Scenes.later(player, TICKS.open, () => play(player, script, exit));
  return true;
}
function play(player, script, exit) {
  // Someone who died while the screen faded is at their respawn, or on the way there.
  if (!Scene.active() || player.getHitpoints() <= 0 || !player.getLocation().equals(new core.Location(...exit))) return stop({ player });
  const { sourceChunk, size, bounds, puddle, angel: angelRow, henja } = cutscene, cache = core.CacheDefinitions;
  const scene = Scenes.open(player, NAME, [bounds], { beforeEnd }, { instance: { sourceChunk, size }, at: cutscene.player, exit });
  Scenes.controls(player, true, true);
  // They stand further from the house than a player sees NPCs.
  player.setNpcViewDistance(Math.max(player.getNpcViewDistance(), cutscene.npcViewDistance));
  // The copy has the square's scenery alone. The lanterns show as this player left them: smashed.
  for (const { symbol, x, y, shape: type, rotation: face } of objects) Scenes.loc(scene, { id: cache.getLocId(symbol), x, y, type, face });
  const angel = Scenes.actor(scene, cache.getNpcId(angelRow.symbol), angelRow.at, angelRow.window);
  Scenes.actor(scene, cache.getNpcId(henja.symbol), henja.at, angelRow.window);
  const on = (tick, run) => Scenes.later(scene, tick - TICKS.open, run);
  on(TICKS.room, () => { look(player, VIEWS.room); Scenes.walk(angel, angelRow.window); });
  on(TICKS.glide, () => { glide(player, VIEWS.room); Scenes.fade(player, false); });
  on(TICKS.gone, () => script.gone(angel));
  on(TICKS.lanterns, () => { script.hush(); look(player, VIEWS.lanterns); });
  on(TICKS.puddle, () => {
    Scenes.loc(scene, { id: cache.getLocId(puddle.symbol), x: puddle.x, y: puddle.y });
    look(player, VIEWS.puddle);
  });
  on(TICKS.yeah, () => {
    look(player, VIEWS.yeah);
    glide(player, VIEWS.yeah);
    player.performAnimation(new core.Animation(cache.getSeqId(cutscene.think)));
    script.seen();
    script.yeah(angel);
  });
  on(TICKS.fadeOut, () => { script.hush(); Scenes.fade(player, true); });
  on(TICKS.end, () => Scenes.end(player, false));
}
function look(player, { from, lookAt }) { Scenes.camera(player, from, lookAt); }
function glide(player, { glide: to, lookAt, rates }) { Scenes.camera(player, to, lookAt, rates); }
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
  player.setNpcViewDistance(record.npcView);
  if (logout || !player.isRegistered()) return;
  record.script.hush();
  if (record.inside) player.moveTo(new core.Location(...record.exit));
  Scenes.fade(player, false);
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
