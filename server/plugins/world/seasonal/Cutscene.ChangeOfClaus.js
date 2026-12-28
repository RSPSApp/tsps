"use strict";

// The invasion (transcript action xO3js3): an icefiend followed by groups of ice spiders and frost crabs comes in through
// Varrock's east gate. Its three shots, the cast's paths and its ticks, counted from the fade, are read off public videos of
// live's scene (server/docs/christmas-2026-source.md). The player waits unseen in the middle of it, as a client draws the
// ground around them.
const { createQuestScenes, standsIn } = require("../../quests/QuestScenes");
const { cutscene } = require("./data/christmas-2026-scene.json");
const Scene = require("./Scene.ChangeOfClaus");
const NAME = "christmas-2026-invasion";
// The gate and its walls stand in their way in the copy too.
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const { ticks: TICKS } = cutscene;
let Scenes = null, core = null;
const playing = new Map();

function init(api) {
  core = api.core;
  Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: "christmas-2026:cutscene-exit" });
}
/** Plays the scene, then puts the player back where they stood and runs `after`; false when it cannot start. */
function start(api, player, after) {
  if (!Scenes || !Scene.active() || playing.has(player)) return false;
  const at = player.getLocation(), exit = [at.getX(), at.getY(), at.getZ()];
  playing.set(player, { after, exit, finished: false, inside: false, npcView: player.getNpcViewDistance(), hidden: player.isAppearanceHidden() });
  Scenes.controls(player, true, true);
  Scenes.fade(player, true);
  Scenes.later(player, TICKS.open, () => play(api, player, exit));
  return true;
}
function play(api, player, exit) {
  // Someone who died while the screen faded is at their respawn, or on the way there.
  if (!Scene.active() || player.getHitpoints() <= 0 || !player.getLocation().equals(new core.Location(...exit))) return stop({ player });
  const { sourceChunk, size, bounds, shots, cast } = cutscene;
  const scene = Scenes.open(player, NAME, [bounds], { beforeEnd, barsFollowers: true }, { instance: { sourceChunk, size }, at: cutscene.player, exit });
  Scenes.controls(player, true, true);
  player.setAppearanceHidden(true);
  // The minions go a little further from the player than NPCs are usually sent.
  player.setNpcViewDistance(Math.max(player.getNpcViewDistance(), cutscene.npcViewDistance));
  const on = (tick, run) => tick > TICKS.open ? Scenes.later(scene, tick - TICKS.open, run) : run();
  for (const { symbol, from, legs } of cast) {
    const npc = Scenes.actor(scene, Scene.archivedId(api, "npc", symbol), [...from, 0], [from[0] - 1, from[1]]);
    if (!npc) continue;
    npc.setFlag(IGNORE_CLIPPING_FLAG, true);
    for (const { tick, to } of legs) on(tick, () => { for (const tile of to) Scenes.walk(npc, [...tile, 0]); });
  }
  for (const shot of shots) on(shot.tick, () => {
    Scenes.camera(player, shot.from, shot.lookAt);
    if (shot.glide) Scenes.camera(player, shot.glide, shot.lookAt, shot.rates);
  });
  on(TICKS.fadeIn, () => Scenes.fade(player, false));
  on(TICKS.fadeOut, () => Scenes.fade(player, true));
  on(TICKS.end, () => finish(player));
}
function finish(player) {
  const record = playing.get(player);
  if (!record) return;
  record.finished = true;
  Scenes.end(player, false);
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
  player.setNpcViewDistance(record.npcView);
  player.setAppearanceHidden(record.hidden);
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
