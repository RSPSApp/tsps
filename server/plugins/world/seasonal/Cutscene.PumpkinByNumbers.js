"use strict";

// The event's three scenes, each part of one conversation with Marika: the crows take to the scarecrow, Postie Pete
// brings the seeds, and a ghost cat comes for her. Shots, places, walks, animations, sounds and their ticks are live's
// (data/halloween-2024-cutscenes.json; server/docs/halloween-2024-source.md).
const { createQuestScenes, holdSceneClicks, standsIn } = require("../../quests/QuestScenes");
const { sourceChunk, size, bounds, player: PLACE, ticks: TICKS, ...SCENES } = require("./data/halloween-2024-cutscenes.json");
const { objects } = require("./data/halloween-2024-archive.json");
const Progress = require("./Progress.PumpkinByNumbers");
const Scene = require("./Scene.PumpkinByNumbers");
const MapWindow = require("./MapWindow.PumpkinByNumbers");
const NAME = "halloween-2024", SCARECROW = "hw24_scarecrow_multi";
let Scenes = null;
/** player -> { api, script, scene, cast, scarecrow, stop, leaving, inside } from the first fade to the last. */
const playing = new Map();

function init(api) {
  Scenes = createQuestScenes(api, { onEnd: ended, recoveryAttribute: "halloween-2024:cutscene-exit" });
  holdSceneClicks(api, active);
}
function active(player) { return playing.has(player); }

/**
 * Fades into a scene; `resume` goes on with the conversation in it, `stop` drops the conversation should the scene end
 * before it does. False when it cannot start.
 */
function start(api, player, name, { resume, stop }) {
  if (!Scenes || !Scene.active() || playing.has(player)) return false;
  const record = { api, script: SCENES[name], scene: null, cast: {}, scarecrow: null, stop, leaving: false, inside: false };
  const from = player.getLocation().clone();
  playing.set(player, record);
  MapWindow.close(player); // Ours: it would cover the scene.
  Scenes.controls(player, true, true);
  Scenes.fade(player, true);
  Scenes.later(player, TICKS.open, () => {
    if (playing.get(player) !== record) return;
    // Someone who died while the screen faded is at their respawn, or on the way there.
    if (!Scene.active() || player.getHitpoints() <= 0 || !player.getLocation().equals(from)) return cancel({ player });
    open(player, record);
    run(player, record, record.script, resume, TICKS.open);
  });
  return true;
}
function open(player, record) {
  const { CacheDefinitions, StatementDialogue } = record.api.core;
  const scene = Scenes.open(player, NAME, [bounds], { beforeEnd, process: attend }, { instance: { sourceChunk, size }, at: PLACE, exit: PLACE });
  record.scene = scene;
  Scenes.controls(player, true, true);
  // The copy has the square's own scenery alone. The event's shows as this player's varbits have it.
  for (const { symbol, x, y, shape: type, rotation: face } of objects) {
    const object = Scenes.loc(scene, { id: CacheDefinitions.getLocId(symbol), x, y, type, face });
    if (symbol === SCARECROW) record.scarecrow = object;
  }
  for (const [role, { npc, at, face }] of Object.entries(record.script.cast)) {
    record.cast[role] = Scenes.actor(scene, CacheDefinitions.getNpcId(npc), [...at, 0], face);
  }
  // Live shows an empty box until the first line.
  StatementDialogue.send(player, "", false);
}
/** Plays one group of cues, whose ticks count on from `now`, then goes on with the conversation. */
function run(player, record, { cues, talk }, resume, now = 0) {
  for (const cue of cues) at(record.scene, cue.tick - now, () => perform(player, record, cue));
  at(record.scene, talk - now, resume);
}
function at(scene, ticks, act) { if (ticks > 0) Scenes.later(scene, ticks, act); else act(); }

function perform(player, record, cue) {
  const { api } = record, { Animation, CacheDefinitions } = api.core, sender = player.getPacketSender();
  const mobile = cue.actor === "player" ? player : record.cast[cue.actor];
  if (cue.stage) Progress.advance(api, player, Progress.STAGE.HEAD, cue.stage);
  if (cue.jingle) sender.sendJingle(cue.jingle);
  if (cue.camera) {
    const [from, lookAt, rate, rate2] = cue.camera;
    Scenes.camera(player, from, lookAt, { rate, rate2 });
  }
  if (cue.fadeIn) Scenes.fade(player, false);
  if (cue.scarecrow) sender.sendObjectAnimation(record.scarecrow, { id: CacheDefinitions.getSeqId(cue.scarecrow) });
  for (const [sound, delay] of cue.sounds ?? []) sender.sendSound(sound, 1, delay);
  if (!mobile) return;
  if (cue.face) turn(player, record, mobile, cue.face);
  if (cue.walk) Scenes.walk(mobile, [...cue.walk, 0]);
  if (cue.seq) mobile.performAnimation(new Animation(CacheDefinitions.getSeqId(cue.seq), cue.delay ?? 0));
  if (cue.say) mobile.forceChat(cue.say);
  for (let step = 0; step < (cue.times ?? 0); step++) at(record.scene, step, () => player.getMovementQueue().stepWhileHeld(...cue.step));
  if (cue.gone) Scenes.removeActor(record.scene, mobile);
}
/** `target` is a tile, or one of the cast ("player" too). */
function turn(player, record, mobile, target) {
  Scenes.face(mobile, Array.isArray(target) ? target : (target === "player" ? player : record.cast[target]).getLocation());
}

/** A silent moment inside a scene: its cues, then the conversation goes on. */
function pause(player, group, resume) {
  const record = playing.get(player);
  if (!record?.scene || record.leaving) return resume();
  run(player, record, record.script[group], resume);
}
/** Fades out of the scene, puts the player back beside Marika and fades in with the conversation's next line. */
function leave(player, resume) {
  const record = playing.get(player);
  if (!record?.scene || record.leaving) return resume();
  record.leaving = true;
  if (record.script.leaves) Progress.advance(record.api, player, Progress.STAGE.HEAD, record.script.leaves);
  Scenes.fade(player, true);
  Scenes.later(record.scene, TICKS.out, () => {
    Scenes.end(player, false);
    Scenes.later(player, TICKS.back - TICKS.out, () => {
      if (playing.get(player) !== record) return;
      playing.delete(player);
      Scenes.fade(player, false);
      if (player.getHitpoints() > 0) resume(); else record.stop();
    });
  });
}

/** How a line is said in a scene: by the scene's own NPC, from its side of the box, with what happens as it shows. */
function line(player, speaker, text) {
  const record = playing.get(player);
  if (!record?.scene || record.leaving) return null;
  const role = Object.keys(record.script.cast).find(name => record.script.cast[name].name === speaker), starts = start => text.startsWith(start);
  return {
    speakerId: role && record.api.core.CacheDefinitions.getNpcId(record.script.cast[role].npc),
    side: (record.script.right ?? []).some(starts) ? "right" : undefined,
    shows() {
      // The player turns to whoever speaks.
      if (role && record.cast[role]) turn(player, record, player, role);
      const cues = record.script.lines?.[Object.keys(record.script.lines).find(starts)] ?? [];
      for (const cue of cues) at(record.scene, cue.tick, () => perform(player, record, cue));
    },
  };
}

/** Each tick of a scene: one whose chat was closed ends, and Marika tells it again when next spoken to. */
function attend(mobile) {
  const record = playing.get(mobile);
  if (record && !record.leaving && mobile.getHitpoints() > 0 && !Scenes.chatOpen(mobile)) Scenes.end(mobile, false);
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
  // On the way out the rest is `leave`'s, but not for somebody who died in it.
  if (record.leaving && !logout && record.inside) return backToMarika(record.api, player);
  playing.delete(player);
  player.getMovementQueue().clearHeldStep();
  if (logout || !player.isRegistered()) return;
  record.stop();
  if (record.inside) backToMarika(record.api, player);
  Scenes.fade(player, false);
}
function backToMarika(api, player) {
  const { Location } = api.core, { at: marika } = SCENES.crows.cast.marika;
  player.moveTo(new Location(...PLACE));
  player.setPositionToFace(new Location(...marika, 0));
}

function cancelAll() { for (const player of [...playing.keys()]) cancel({ player }); }
/** Ends the scene early without what follows it; a logout is saved where the scene leaves the player. */
function cancel({ player }, logout = false) {
  const record = playing.get(player);
  if (!record) return;
  Scenes.cancel(player);
  record.leaving = false;
  if (Scenes.get(player)) return Scenes.end(player, logout);
  if (!logout) Scenes.controls(player, false);
  ended(player, null, logout);
}

module.exports = { init, active, start, pause, leave, line, cancel, cancelAll };
