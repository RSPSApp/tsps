/**
 * The scene toolkit Another Slice of H.A.M.'s instanced parts share: one private copy of the map per player
 * (QuestScenes), the cutscene client state, the camera, the actors' scripted steps, the crates' hide pose, and
 * transcript playback with the capture's cues hung on its lines.
 *
 * A conversation is the Wiki transcript's, so the words stay in npc-dialogues.json; `cues` say what else live does on a
 * line: `{ text, head, turn, move, look, drift, sounds, run, hold, pause, after }`, matched by the line's opening words.
 * Ticks and coordinates are those of the rsprox recording AnotherSliceOfHAM.bin (rev 243.1, private), described in
 * docs/quests/another-slice-of-ham/README.md.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { onTheWay } = require("../../world/Landing");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const SCENE_EXIT_ATTRIBUTE = "another-slice-of-ham:scene-exit";
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const ATMOSPHERE_UID = (161 << 16) | 1;
/** cam_moveto_v3 / cam_lookat_v3 jump there ("INSTANT"), or drift at rate 1. */
const JUMP = { rate: 232, rate2: 232, heightRelative: false };
const DRIFT = { rate: 1, rate2: 1, heightRelative: false };
const SHAKE_AXES = 5;
/** human_hide_start, human_hide_loop, human_hide_stand: the pose behind a crate. */
const HIDE_START_ANIM = 10029;
const HIDE_LOOP_ANIM = 10030;
const HIDE_STAND_ANIM = 6198;
const HIDE_LOOP_TICKS = 2;
const VARBIT_HIDING = 3558; // slice_hiding
/** Ticks without a chatbox before a scene whose conversation was closed under it is given up. */
const LOST_CHAT_TICKS = 2;
const SOUND_VOLUME = 255;
const FIGHT_SOUND_RADIUS = 10;
/**
 * From a new map to what plays on it: live waits for the client to have built it (map_build_complete), which this server is
 * not told. Five is an approximation. Tower map to line: 70d t1456-1460, f46 t1451-1458, feb24 t5809-5812.
 */
const MAP_TICKS = 5;

function chebyshev(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

/** `talks`: the quest's talks (Talk.AnotherSliceOfHAM). */
module.exports = function createSliceStage(api, talks) {
  const { Animation, Graphic, HitDamage, HitMask, ObjectManager } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: SCENE_EXIT_ATTRIBUTE });
  /** player -> the state of the copy they are in. */
  const states = new Map();
  /** Players out of a copy whose view is still dark. */
  const leaving = new WeakMap();

  function stateOf(player) {
    return states.get(player) ?? null;
  }

  /** Whether the player still stands in the copy: one moved out of it is, for up to a tick, still its scene's. */
  function inCopy(state) {
    return states.get(state.player) === state && state.scene.area?.contains(state.player.getLocation()) === true;
  }

  /** Puts the player in a copy; `spec` is { kind, source, size, bounds, at, exit, music, dark, canAttack, canTeleport, onTick, onEnd }; `dark`: the view is out already. */
  function open(player, spec) {
    finishView(player);
    const state = { player, ...spec, scene: null, actors: {}, cutscene: false, hidden: false, talk: null, tick: 0 };
    const rules = {
      beforeEnd: cancelCopyMove,
      canTeleport: () => (state.cutscene ? false : null),
      npcAggression: () => false,
      canAttack: (attacker, target, method) => (state.canAttack ? state.canAttack(attacker, target, method) : false),
      multi: true,
      barsFollowers: true,
      get musicTrack() { return state.music ?? null; },
    };
    state.scene = Scenes.open(player, `Another Slice of H.A.M. ${spec.kind}`, spec.bounds, rules,
      { instance: { sourceChunk: spec.source, size: spec.size }, at: spec.at, exit: spec.exit });
    states.set(player, state);
    tick(state);
    return state;
  }

  // A pending ForceMovementTask keeps its original absolute tile, even after the copy is gone.
  function cancelCopyMove(player, scene) {
    const move = player.getForceMovement();
    if (move && (scene.area ?? scene.leftArea)?.contains(move.getStart())) player.setForceMovement(null);
  }

  // moveTo can run just before the task's last tick, before the area sees the departure.
  // The task itself calls moveTo only after checking the move and computing its landing.
  function beforeMove(player) {
    if (player.getCreationMenu?.()) talks.beforeMove(player);
    const state = states.get(player);
    if (state) cancelCopyMove(player, state.scene);
  }

  /** A second copy inside the same scene, with its own kind; the old copy's actors and locs go. */
  function swap(state, { kind, source, size, at, exit, music }) {
    state.kind = kind;
    state.actors = {};
    if (music !== undefined) state.music = music;
    cancelCopyMove(state.player, state.scene);
    Scenes.swap(state.scene, { sourceChunk: source, size }, at);
    if (exit) {
      state.scene.exit = exit;
      state.player.setAttribute(SCENE_EXIT_ATTRIBUTE, exit);
    }
  }

  function tick(state) {
    Scenes.later(state.scene, 1, () => {
      if (states.get(state.player) !== state) return;
      // Killed or teleported out: the scene ends as the area notices, and nothing here moves the player again.
      if (!state.scene.area?.contains(state.player.getLocation())) return tick(state);
      state.tick++;
      if (state.hidden) tickHide(state);
      if (state.talk && !watchTalk(state)) return;
      state.onTick?.(state);
      if (states.get(state.player) === state) tick(state);
    });
  }

  /** Ends the copy; `to` is the real tile the player comes out on. */
  function leave(state, to = null) {
    const { player } = state;
    if (states.get(player) !== state) return;
    Scenes.end(player, false);
    if (to) player.moveTo(new api.core.Location(...to));
  }

  /** The view fades out or back; a scene that ends in the dark gives it back (`sceneEnded`). */
  function fade(state, out) {
    state.dark = out;
    Scenes.fade(state.player, out);
  }

  /** Out of a copy with the view left dark, for the next one to bring back. */
  function leaveDark(state, to) {
    state.dark = false;
    leave(state, to);
  }

  /**
   * Out of a copy behind a faded view: the view comes back once the client has the real map, and the controls (and what a
   * cutscene took) with it; then `done()`. Whatever has the player before then (a death, a teleport) still gives them back.
   */
  function leaveFaded(state, to, done) {
    const { player, cutscene: staged } = state;
    if (states.get(player) !== state) return;
    state.keepsHold = true;
    Scenes.end(player, false, { release: false });
    leaving.set(player, state);
    player.getMovementQueue().reset().setBlockMovement(true);
    player.moveTo(new api.core.Location(...to));
    const there = onTheWay(player);
    Scenes.later(player, MAP_TICKS, () => {
      if (leaving.get(player) !== state) return;
      finishView(player);
      if (states.has(player)) return;
      if (staged) release(player);
      else player.getMovementQueue().setBlockMovement(false);
      Scenes.fade(player, false);
      if (there()) done?.();
    });
  }

  // Player-keyed timers do not run after logout. Restore overrides there too.
  function finishView(player) {
    const state = leaving.get(player);
    if (!state) return;
    leaving.delete(player);
    state.restoreView?.();
  }

  function loggedOut({ player }) {
    finishView(player);
  }

  function release(player) {
    Scenes.controls(player, false, true);
    player.getPacketSender().sendCameraReset();
    Scenes.restoreTabs(player);
  }

  function sceneEnded(player, scene, logout) {
    const state = states.get(player);
    if (!state || state.scene !== scene) return;
    states.delete(player);
    state.walk?.stop();
    if (state.hidden) stand(state, false);
    if (state.cutscene && !logout && !state.keepsHold) cutscene(state, false);
    if (state.dark && !logout && !state.keepsHold) Scenes.closeFade(player);
    state.onEnd?.(state, logout);
  }

  function later(state, ticks, callback) {
    if (ticks <= 0) return callback();
    Scenes.later(state.scene, ticks, () => { if (inCopy(state)) callback(); });
  }

  // ---- the cutscene's client state, camera, sound ---------------------------------------------------------

  function cutscene(state, on) {
    const { player } = state;
    state.cutscene = on;
    Scenes.controls(player, on, true);
    if (on) {
      Scenes.hideTabs(player);
      for (let axis = 0; axis < SHAKE_AXES; axis++) shake(state, axis, 0);
    } else {
      player.getPacketSender().sendCameraReset();
      Scenes.restoreTabs(player);
    }
  }

  function shake(state, axis, random) {
    CameraShake.send(state.player.getPacketSender(), "atmospheric", axis, random, 0, 0);
  }

  function move(state, [x, y, height], rates = JUMP) {
    const at = Scenes.tileFor(state.scene, [x, y, 0]);
    state.player.getPacketSender().sendCameraMoveTo(at.getX(), at.getY(), height, rates);
  }

  function look(state, [x, y, height], rates = JUMP) {
    const at = Scenes.tileFor(state.scene, [x, y, 0]);
    state.player.getPacketSender().sendCameraLookAt(at.getX(), at.getY(), height, rates);
  }

  /** A sound at a mobile's own tile, as a fight of the scene's has them. */
  function soundAt(mobile, id) {
    if (mobile) api.core.Sounds.playAreaSoundAt(mobile, new api.core.Sound(id, 1, 0, 1), FIGHT_SOUND_RADIUS);
  }

  function sound(state, id, { loops = 1, delay = 0 } = {}) {
    state.player.getPacketSender().sendSoundEffect(id, loops, delay, SOUND_VOLUME);
  }

  function anim(mobile, id, delay = 0) {
    mobile?.performAnimation?.(new Animation(id, delay));
  }

  function spotanim(mobile, id, height = 0) {
    mobile?.performGraphic?.(Graphic.atHeight(id, height));
  }

  /** An overlay over the whole view (the flashbang's flash, the train going by); closed after `ticks`. */
  function overlay(state, group, ticks) {
    const sender = state.player.getPacketSender();
    const mount = sender.mountSubInterface(ATMOSPHERE_UID, group, 1);
    if (ticks) later(state, ticks, () => sender.closeSubInterfaceMount(mount));
    return mount;
  }

  // ---- actors ---------------------------------------------------------------------------------------------

  function actor(state, name, id, tile, face) {
    const npc = Scenes.actor(state.scene, id, tile, face);
    if (!npc) return null;
    npc.setScriptedMovement?.(true);
    npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
    if (name) state.actors[name] = npc;
    return npc;
  }

  function remove(state, name) {
    const npc = state.actors[name];
    delete state.actors[name];
    if (npc) Scenes.removeActor(state.scene, npc);
  }

  /** Where a mobile stands, in source coordinates. */
  function at(mobile) {
    const tile = Scenes.toSource(mobile);
    return [tile.getX(), tile.getY(), tile.getZ()];
  }

  /** Walks a mobile to a source tile, a tile a tick (two for a running player). */
  function walk(mobile, [x, y, z]) {
    if (!mobile) return;
    const to = Scenes.tileFor(mobile, [x, y, z ?? mobile.getLocation().getZ()]);
    if (mobile.isNpc?.()) mobile.setMovementSteps?.(1);
    mobile.getMovementQueue().reset().addSteps(to);
  }

  /** The player's scripted walk, a tile a tick along source `tiles`; clicks are dropped until it is done. */
  function walkPlayer(state, tiles, done, { tilesPerTick = 1 } = {}) {
    const { player } = state;
    const path = tiles.map(([x, y]) => Scenes.tileFor(player, [x, y, player.getLocation().getZ()])).map((tile) => [tile.getX(), tile.getY()]);
    player.getMovementQueue().reset();
    state.walk = ObstacleRunner.run({ player }, [{ walk: path, tilesPerTick }], {
      onFinish: () => {
        state.walk = null;
        if (states.get(player) !== state) return;
        if (state.cutscene) player.getMovementQueue().reset().setBlockMovement(true);
        done?.();
      },
    });
  }

  function face(mobile, tile) {
    if (mobile) Scenes.face(mobile, tile);
  }

  function place(state, tile) {
    Scenes.place(state.player, tile);
  }

  /** A loc of the scene; the copy's own loc in that slot goes first, with its collision. */
  function loc(state, id, x, y, { type = 10, rotation = 0, z = 0 } = {}) {
    const covered = state.scene.area?.getTemplateObject?.(Scenes.tileFor(state.scene, [x, y, z]), type);
    if (covered && covered.getId() !== id) ObjectManager.deregister(covered, true);
    return Scenes.loc(state.scene, { id, x, y, z, type, face: rotation });
  }

  function removeLoc(state, object) {
    if (!object) return;
    const index = state.scene.locs.indexOf(object);
    if (index >= 0) state.scene.locs.splice(index, 1);
    ObjectManager.deregister(object, true);
  }

  /** A hitsplat of the scene's own (nobody's attack): `amount` 0 shows the blue zero. */
  function hit(mobile, amount) {
    if (!mobile || mobile.getHitpoints() <= 0) return;
    mobile.getCombat().getHitQueue().addPendingDamage([new HitDamage(amount, amount > 0 ? HitMask.RED : HitMask.BLUE)]);
  }

  // ---- hiding ---------------------------------------------------------------------------------------------

  function setHiding(player, value) {
    player.getPacketSender().sendVarbit(VARBIT_HIDING, value ? 1 : 0);
  }

  /** Hide-behind: the player goes to the crate's near tile, crouches, and stays hidden until they step away. */
  function hide(state, tile, faceTile) {
    const { player } = state;
    const crouch = () => {
      if (chebyshev(at(player), tile) !== 0) return;
      state.hidden = { tile, since: state.tick };
      face(player, faceTile);
      anim(player, HIDE_START_ANIM);
      setHiding(player, true);
    };
    const distance = chebyshev(at(player), tile);
    if (distance === 0) return crouch();
    player.getMovementQueue().reset();
    Scenes.walk(player, [tile[0], tile[1], player.getLocation().getZ()]);
    later(state, distance + 1, crouch);
  }

  function tickHide(state) {
    const { player, hidden } = state;
    if (chebyshev(at(player), hidden.tile) !== 0) return stand(state);
    if ((state.tick - hidden.since) % HIDE_LOOP_TICKS === 0) anim(player, HIDE_LOOP_ANIM);
  }

  function stand(state, pose = true) {
    state.hidden = false;
    setHiding(state.player, false);
    if (pose) anim(state.player, HIDE_STAND_ANIM);
  }

  // ---- conversations --------------------------------------------------------------------------------------

  /**
   * Plays a transcript variant in the copy. `talk` is { npcId, variant, cues, actions, heads, cast, select, lost }:
   * `heads` gives each speaker's chathead, `cast` the actor the player turns to as that speaker talks, `actions` the
   * handlers of the transcript's action steps by id, `lost` what happens when the chatbox is closed under the scene.
   */
  function play(state, talk) {
    state.talk = { cues: [], actions: {}, heads: {}, cast: {}, missing: 0, ...talk };
    const started = talks.play(state.player, talk.npcId, talk.variant, { select: talk.select, here: () => inCopy(state) });
    if (!started) state.talk = null;
    return started;
  }

  function endTalk(state) {
    state.talk = null;
  }

  /** False once the scene was given up because its conversation is gone. */
  function watchTalk(state) {
    const { talk, player } = state;
    if (talks.isOn(player)) {
      talk.missing = 0;
      return true;
    }
    if (++talk.missing < LOST_CHAT_TICKS) return true;
    state.talk = null;
    talk.lost?.(state);
    return states.get(player) === state;
  }

  function talkOf(event) {
    const state = states.get(event.player);
    const { page, variant } = event.playing ?? {};
    return page === talks.PAGE && state?.talk?.variant === variant ? state : null;
  }

  function turn(state, name, to) {
    const other = to === "player" ? state.player : state.actors[to];
    face(state.actors[name], other ? other.getLocation() : to);
  }

  function runCue(state, cue) {
    // `turn`: the actor who turns, and the source tile or the actor (or "player") they turn to.
    if (cue.turn) turn(state, ...cue.turn);
    if (cue.move) move(state, cue.move);
    if (cue.look) look(state, cue.look);
    if (cue.drift) move(state, cue.drift, DRIFT);
    if (cue.drifted) look(state, cue.drifted, DRIFT);
    for (const [id, loops] of cue.sounds ?? []) sound(state, id, { loops });
    cue.run?.(state);
  }

  function handleLine(event) {
    const state = talkOf(event);
    if (!state) return;
    const { talk } = state;
    const speaker = typeof event.step.player === "string" ? null : event.step.speaker;
    const cue = talk.cues.find(({ text }) => String(event.text).startsWith(text));
    const head = cue?.head ?? (speaker ? talk.heads[speaker] : undefined);
    if (head !== undefined) event.speakerId = head;
    const listener = speaker ? cue?.faces ?? talk.cast[speaker] : null;
    event.before = () => {
      if (states.get(state.player) !== state) return;
      if (cue) runCue(state, cue);
      const npc = listener ? state.actors[listener] : null;
      if (npc) state.player.setPositionToFace(npc.getLocation());
    };
    if (cue?.hold) event.holdTicks = cue.hold;
    if (cue?.pause) event.pauseTicks = cue.pause;
    if (cue?.after) event.after = () => { if (states.get(state.player) === state) cue.after(state); };
  }

  function handleAction(event) {
    const state = talkOf(event);
    state?.talk.actions[event.stepId]?.(state, event);
  }

  /** The quest's other holds on a player (Oldak's trip): checks of their own. */
  const holds = [];

  /** Whether a cutscene has the player: Escape, a side tab or an emote would close the line its next step follows. The scroll may be closed. */
  function held(player) {
    const state = states.get(player);
    return (state?.cutscene === true && state.phase !== "complete") || leaving.has(player) || holds.some((hold) => hold(player));
  }

  ObstacleRunner.init(api);
  api.onPlayerLogout(loggedOut);
  api.core.Mobile.onBeforeTeleport(beforeMove);
  holdSceneClicks(api, held);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);

  return {
    Scenes, MAP_TICKS, JUMP, DRIFT, stateOf, open, swap, leave, leaveDark, leaveFaded, fade, later, cutscene, shake, move, look, sound, soundAt, anim, spotanim, overlay,
    actor, remove, at, walk, walkPlayer, face, place, loc, removeLoc, hit, hide, stand, setHiding, play, endTalk, holds,
    distance: chebyshev,
  };
};
