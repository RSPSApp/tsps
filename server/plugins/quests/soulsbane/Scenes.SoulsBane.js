/**
 * A Soul's Bane's rooms and cut scenes. A `run` is one trip down the rift: one private scene that moves from room to
 * room (Scenes.swap, as live rebuilds its region), with the monsters of the room it is in. Scenes are scripts: a
 * generator yields a number of ticks to wait, or a step (`box`, `say`, `release`) that resumes it on the
 * player's continue. A script dies with its run, or when another one starts.
 *
 * A script knows its own box. One the player closes in a cut scene puts them out at the rift (Wiki); in a room it counts
 * as its continue, as live plays it. When anything else takes the box's place the script is over and the new box stays,
 * and a death, a teleport or a forced move ends it on that tick.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const Talk = require("./Talk.SoulsBane");
const CameraShake = require("../../interface/CameraShake.plugin");
const { taken } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const { BOUNDS, NPC, SILENCE, SURFACE, VARBIT } = require("./Common.SoulsBane");

const EXIT_ATTRIBUTE = "souls-bane:scene-exit";
const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds
const SOUND_RANGE = 10;
// MIDI_JINGLE lengths in ms, common to both rev 243 runs (00053d5d and ef167fcf).
// Several scenes reuse a cue. The duration does not control the script's next step.
const JINGLE_LENGTH_MS = {
  178: 45250,
  180: 13030,
  181: 24000,
  182: 15808,
  183: 17454,
  184: 76110,
  266: 1000,
};
const VIEW_UID = (161 << 16) | 1;
const WALK_ONLY_SOURCE = "souls-bane:scene-walk";
/** The recordings' cut scenes go on two ticks after their region is built (three on the slower client's). */
const REGION_READY = 2;
const FAST = { rate: 232, rate2: 100 };
const DRIFT = { rate: 4, rate2: 4 };

function createSoulsBaneScenes(api, ctx) {
  const {
    ActionDialogue, Animation, CacheDefinitions, ChatType, DialogueChainBuilder, Location, NpcDialogue, PlayerDialogue, StatementDialogue,
  } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  /** player -> { player, scene, room, monsters: Map(npc -> meta), script, box, cinematic, locked, held, walking } */
  const runs = new Map();
  /** Player -> the quest's last overlay: a fade or the reaper's faces. */
  const overlays = new WeakMap();

  // ==========================================================================
  // The run
  // ==========================================================================

  const runOf = (player) => runs.get(player) ?? null;

  /** Whether a click has to wait: a cut scene, a dark hole or a room that has just been overcome has the player. */
  const busy = (run) => run.cinematic || run.locked || run.held;

  function setVarbit(player, id, value) {
    player.getPacketSender().sendVarbit(id, value | 0);
  }

  /** Puts the player in `room`: their first one opens the scene, the next ones replace its copy. */
  function enter(player, room, at = room.at) {
    let run = runs.get(player);
    player.getCombat().reset();
    if (!run) {
      run = {
        player, scene: null, room, monsters: new Map(), script: null, box: null,
        cinematic: false, locked: false, held: false, walking: false, strolling: false,
      };
      runs.set(player, run);
      const rules = {
        musicTrack: room.music,
        multi: room.multi === true,
        canTeleport: () => (busy(run) ? false : null),
        npcAggression: (_player, npc) => aggression(run, npc),
        beforeEnd: () => { run.inside = standsInside(run); },
      };
      run.scene = Scenes.open(player, "souls-bane", BOUNDS, rules, { instance: room.copy, at, exit: SURFACE });
    } else {
      run.monsters.clear();
      run.room = room;
      Scenes.swap(run.scene, room.copy, at);
    }
    run.scene.rules.multi = room.multi === true;
    music(run, room.music);
    return run;
  }

  /**
   * None while a cut scene or a dark hole has the player. Tolna's heads attack on sight, whatever the player's level
   * or how long they have been down here: the recording's east head shoots as the chamber fades in, before the
   * player clicks one (issue 8179). So does a hopeless creature in its first form (rsprox 00053d5d tick 2781 and ef167fcf
   * tick 3664, players over twice its level); risen again it leaves the player alone until it is hit.
   */
  function aggression(run, npc) {
    if (busy(run)) return false;
    const meta = metaOf(npc);
    if (meta?.kind === "tolna") return true;
    return meta?.kind === "hopeless" ? meta.phase === 1 : null;
  }

  function standsInside(run) {
    const area = run.scene?.area ?? run.scene?.leftArea;
    return area?.contains?.(run.player.getLocation()) === true;
  }

  /** The scene is over (left, died, teleported, logged out): whoever still stands in the copy goes back to the rift. */
  function sceneEnded(player, _scene, logout) {
    const run = runs.get(player);
    if (!run) return;
    runs.delete(player);
    run.script = null;
    closeBox(run);
    player.setWalkOnly?.(WALK_ONLY_SOURCE, false);
    const filmed = run.cinematic;
    run.cinematic = run.locked = run.held = run.walking = false;
    ctx.roomLeft(player);
    if (logout) return;
    if (filmed) cinematicState(player, false);
    closeOverlay(player);
    if (run.inside) player.moveTo(new Location(...SURFACE));
  }

  /** Back up the rope. */
  function leave(player) {
    if (runs.has(player)) Scenes.end(player, false);
    player.moveTo(new Location(...SURFACE));
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You've returned to the entrance.");
  }

  function inRoom(run, room) {
    return runs.get(run.player) === run && run.room === room;
  }

  /** Puts an overlay over the whole view. Its slot is everyone's, so `closeOverlay` closes only what was put there here. */
  function overlay(player, group) {
    overlays.set(player, player.getPacketSender().mountSubInterface(VIEW_UID, group, 1));
  }

  function fade(player, ...how) {
    overlays.set(player, Scenes.fade(player, ...how));
  }

  function closeOverlay(player) {
    const mount = overlays.get(player);
    if (mount) player.getPacketSender().closeSubInterfaceMount(mount);
    overlays.delete(player);
  }

  // ==========================================================================
  // Scripts
  // ==========================================================================

  function play(run, steps) {
    closeBox(run); // the last script's
    const script = { transitioning: false, boxed: false, answer: null, each: null };
    run.script = script;
    const running = () => run.script === script && runs.get(run.player) === run;
    const advance = () => {
      if (!running()) return;
      if (carried(run)) return;
      if (!standsInside(run)) { // moved out this tick, before the room could end
        drop(run);
        return;
      }
      // A timer may fire before this tick's watch, even on the last tick of a held box.
      if (run.box !== null && !boxUp(run)) {
        lose(run, script);
        return;
      }
      script.answer = null;
      const { value, done } = steps.next();
      if (done) {
        if (run.script === script) run.script = null;
      } else if (typeof value === "number") {
        Scenes.later(run.scene, value, advance);
      } else {
        ask(run, script, value, advance);
      }
    };
    const watch = () => {
      if (!running()) return;
      if (carried(run)) return;
      if (disturbed(run, script)) lose(run, script);
      else script.each?.();
      if (running()) Scenes.later(run.scene, 1, watch);
    };
    advance();
    Scenes.later(run.scene, 1, watch);
  }

  /** Puts a line up and waits for its continue. */
  function ask(run, script, show, advance) {
    script.transitioning = false;
    let answered = false;
    script.answer = () => {
      if (answered) return;
      answered = true;
      advance();
    };
    show(script.answer);
  }

  const chatUp = (player) => (player.getPacketSender().getChatboxGroupId?.() ?? -1) >= 0;
  function boxUp({ player, box }) {
    const sender = player.getPacketSender();
    return box !== null && sender.getChatboxOwner() === box && !Talk.underMenu(sender, box);
  }

  /** Whether the script's box is gone, or something else has the chat between two of its boxes. */
  function disturbed(run, script) {
    if (run.box !== null) return !boxUp(run);
    return script.boxed && chatUp(run.player);
  }

  /**
   * In a cut scene "you'll teleport out and be forced to go through them again" (Wiki). In a room a closed line is a
   * continued one: the recordings' player clicks away from two of them and the memory they lead to plays all the same
   * (rsprox 00053d5d ticks 869 and 1947, ef167fcf tick 2608). A box that something else opened ends the script and stays.
   */
  function lose(run, script) {
    const manager = run.player.getDialogueManager();
    if (run.box !== null && manager.getOwner() === run.box) manager.reset(); // a box sent on its own leaves the old line's chain
    closeBox(run);
    if (run.cinematic) leave(run.player);
    else if (!chatUp(run.player) && script.answer) script.answer();
    else {
      drop(run);
      release(run);
    }
  }

  /** The script is over, wherever it was. A death or a teleport frees the player itself, and the run ends with it. */
  function drop(run) {
    run.script = null;
    closeBox(run);
    closeOverlay(run.player);
  }

  /** Whether something else has the player now: the script is over then. */
  function carried(run) {
    const { player } = run;
    if (!gone(player)) return false;
    const unfinished = run.cinematic || run.script?.transitioning;
    drop(run);
    if (taken(player)) return true;
    // Release controls now. A player still in an unfinished room after landing can retry from the rift.
    run.walking = run.strolling = false;
    player.setWalkOnly(WALK_ONLY_SOURCE, false);
    if (run.cinematic) cinematic(run, false);
    release(run);
    if (unfinished) leaveOnceDown(run);
    return true;
  }

  function leaveOnceDown(run) {
    Scenes.later(run.scene, 1, () => {
      if (runs.get(run.player) !== run || taken(run.player)) return;
      if (gone(run.player)) leaveOnceDown(run);
      else if (standsInside(run)) leave(run.player); // elsewhere the run ends by itself, and they stay there
    });
  }

  /** Gives a player back who was held in the room. */
  function release(run) {
    if (run.locked) lock(run, false);
    if (run.held) hold(run, false);
  }

  /** Closes the script's own box, and no other. */
  function closeBox(run) {
    const box = run.box;
    run.box = null;
    if (box !== null && !Talk.retireUnderMenu(api, run.player, box)) run.player.getPacketSender().closeChatboxFor(box);
  }

  /** A box of the script's own, with nothing left of whatever chat was open. */
  function openBox(run) {
    run.box = {};
    if (run.script) run.script.boxed = true;
    return run.box;
  }

  /** Shows `entry` and resumes the script on its continue, the box closing first. */
  function continuable(run, entry, resume) {
    const box = openBox(run);
    run.player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(entry)
      .add(new ActionDialogue(1, { execute: () => {
        if (run.box !== box || !boxUp(run)) return;
        closeBox(run);
        resume();
      } })), box);
  }

  /** A message box with no continue: the recording's timed lines, and its empty box under a fade. */
  function held(run, text = "") {
    const box = openBox(run);
    run.heldText = text;
    run.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, {
      execute: () => run.player.getPacketSender().withChatboxOwner(box, () => StatementDialogue.send(run.player, text, false)),
    }, true)), box);
  }

  /** Step: the held line comes again, with its continue. */
  const again = (run) => (resume) => {
    if (boxUp(run)) continuable(run, new StatementDialogue(0, run.heldText), resume);
  };

  /** Step: a message box to click through. */
  const box = (run, text) => (resume) => continuable(run, new StatementDialogue(0, text), resume);

  /** Step: the player's own line. */
  const me = (run, text, head) => (resume) => continuable(run, new PlayerDialogue(0, text, head), resume);

  /** Step: an actor's line, over their head as well (`over` where the two differ), with the player turned to them. */
  const say = (run, actor, name, text, head, over = text) => (resume) => {
    if (actor) Scenes.face(run.player, actor.getLocation());
    actor?.forceChat(over);
    continuable(run, new NpcDialogue(0, actor?.getId?.() ?? NPC.TOLNA_YOUNG, text, name, head), resume);
  };

  // ==========================================================================
  // Cut scene state
  // ==========================================================================

  function sendVar(player, kind, name, value) {
    const id = kind === "varbit" ? CacheDefinitions?.getVarbitId?.(name) : CacheDefinitions?.getVarpId?.(name);
    if (id == null) return;
    if (kind === "varbit") player.getPacketSender().sendVarbit(id, value);
    else player.getPacketSender().sendConfig(id, value);
  }

  function cinematicState(player, on) {
    const sender = player.getPacketSender();
    Scenes.controls(player, on, true);
    sendVar(player, "varbit", "fov_clamp", on ? 1 : 0);
    sendVar(player, "varbit", "draw_distance_max_override", on ? 1 : 0);
    sendVar(player, "varbit", "option_hide_rooftops_override", on ? 1 : 0);
    sendVar(player, "varp", "option_areasounds_override", on ? Number(sender.getVarp?.(AREA_SOUND_VOLUME_VARP)) || 0 : 0);
    sendVar(player, "varp", "areasounds_override", on ? 1 : 0);
    if (!on) {
      Scenes.restoreTabs(player);
      sender.sendCameraReset();
      return;
    }
    Scenes.hideTabs(player);
    for (let axis = 0; axis < 5; axis++) CameraShake.send(sender, "atmospheric", axis, 0, 0, 0);
  }

  function cinematic(run, on) {
    run.cinematic = on;
    if (!on) run.held = false;
    cinematicState(run.player, on);
  }

  /** Holds the player still with the minimap dark (a dark hole, a door that leads nowhere). */
  function lock(run, on) {
    run.locked = on;
    Scenes.controls(run.player, on);
  }

  /** Holds the player still in a room they have just overcome, the minimap lit: the recordings' clicks there do nothing. */
  function hold(run, on = true) {
    run.held = on;
    run.player.getMovementQueue().reset().setBlockMovement(on);
  }

  /** Steps: fade out, then the next region with the cut scene on; `boxed` under an empty box, as Tolna's voice is about to speak. */
  function* filmIn(run, room, { at, boxed = false } = {}) {
    hold(run);
    fade(run.player, true);
    yield 3;
    enter(run.player, room, at);
    cinematic(run, true);
    if (boxed) held(run);
  }

  /**
   * Steps: fade out, then the room again and, a tick later, the controls and the light back. `boxed` under an empty box;
   * `built` runs as the room is there; `slow` has the controls back with the room and the light two ticks after.
   */
  function* filmOut(run, room, { at, boxed = false, built, slow = false } = {}) {
    if (boxed) held(run);
    fade(run.player, true);
    yield 3;
    enter(run.player, room, at);
    built?.();
    if (!slow) yield 1;
    closeBox(run);
    // Controls can return before setup finishes. The script ends after setup or yields a line in the ready room.
    run.script.transitioning = true;
    run.script.boxed = false;
    cinematic(run, false);
    if (slow) {
      hold(run);
      yield REGION_READY;
      hold(run, false);
    }
    fade(run.player, false);
  }

  /** The scene walks the player to a tile, one a tick whatever their run setting; clicks wait for it. */
  function walkPlayer(run, tile) {
    run.walking = true;
    run.player.setWalkOnly(WALK_ONLY_SOURCE, true);
    run.player.getMovementQueue().setBlockMovement(false);
    Scenes.walk(run.player, tile);
  }

  function endWalk(run) {
    run.walking = false;
    run.player.setWalkOnly(WALK_ONLY_SOURCE, false);
    run.player.getMovementQueue().reset().setBlockMovement(true);
  }

  /** The player sets off at a walk by themselves, for `ticks` tiles; their next click has them run again. */
  function stroll(run, [x, y], ticks) {
    const { player } = run;
    player.setWalkOnly(WALK_ONLY_SOURCE, true);
    player.getMovementQueue().reset();
    Scenes.walk(player, [x, y, 0]);
    run.strolling = true;
    Scenes.later(run.scene, ticks, () => endStroll({ player }));
  }

  /**
   * A click on the ground: it ends a stroll's pace, and a room's line, though the player is held (rsprox 00053d5d tick 869).
   */
  function clicked({ player }) {
    endStroll({ player });
    const run = runs.get(player);
    const answer = run?.held && !run.cinematic && boxUp(run) ? run.script?.answer : null;
    if (!answer) return;
    closeBox(run);
    answer();
  }

  /** A continue on another's box over the script's, before the dialogue hears of it: the script is over, and the continue is that box's own. */
  function continued(event) {
    const { player, groupId } = event;
    const run = runs.get(player), script = run?.script;
    if (!script || run.box === null || boxUp(run) || groupId !== player.getPacketSender().getChatboxGroupId()) return;
    if (Talk.underMenu(player.getPacketSender(), run.box)) event.handled = true;
    if (!carried(run)) lose(run, script);
  }

  function endStroll({ player }) {
    const run = runs.get(player);
    if (!run?.strolling) return;
    run.strolling = false;
    player.setWalkOnly(WALK_ONLY_SOURCE, false);
  }

  function camera(run, move, look, rates = FAST, lookRates = rates) {
    Scenes.camera(run.player, move, look, rates, lookRates);
  }

  function look(run, [x, y, height], { rate, rate2 } = DRIFT) {
    const tile = Scenes.tileFor(run.player, [x, y, 0]);
    run.player.getPacketSender().sendCameraLookAt(tile.getX(), tile.getY(), height, { rate, rate2 });
  }

  function move(run, [x, y, height], { rate, rate2 } = DRIFT) {
    const tile = Scenes.tileFor(run.player, [x, y, 0]);
    run.player.getPacketSender().sendCameraMoveTo(tile.getX(), tile.getY(), height, { rate, rate2 });
  }

  // ==========================================================================
  // Sound and actors
  // ==========================================================================

  function sound(player, id, delay = 0, loops = 1) {
    player.getPacketSender().sendSoundEffect(id, loops, delay, 255);
  }

  function areaSound(id, location, player) {
    player.getPacketSender().sendAreaSound(id, location.getX(), location.getY(), location.getZ(), 1, 0, SOUND_RANGE);
  }

  function music(run, track) {
    run.scene.rules.musicTrack = track;
    const session = run.player.getSession?.();
    if (typeof session?.setCurrentMusicTrack === "function") session.setCurrentMusicTrack(track);
    else run.player.getPacketSender().sendSong(track);
    if (track !== SILENCE) api.emitCustomEvent("music:unlock-track", { player: run.player, trackId: track });
  }

  /** The room's music stops for a cut scene's jingle. */
  function jingle(run, id) {
    music(run, SILENCE);
    run.player.getPacketSender().sendJingle(id, JINGLE_LENGTH_MS[id]);
  }

  function anim(mobile, id) {
    mobile?.performAnimation?.(new Animation(id));
  }

  function actor(run, id, [x, y], options = {}) {
    return Scenes.actor(run.scene, id, [x, y, 0], options.face, options);
  }

  /** A monster of the room the run is in; `meta.kind` says whose hooks answer for it. */
  function monster(run, id, tile, meta, options = {}) {
    const npc = actor(run, id, tile, { wanderRadius: 4, ...options });
    if (npc) run.monsters.set(npc, { ...meta, run, npc });
    return npc;
  }

  function metaOf(npc) {
    const owner = npc?.__questSceneOwner;
    return owner ? runs.get(owner)?.monsters.get(npc) ?? null : null;
  }

  function removeMonster(run, npc) {
    run.monsters.delete(npc);
    Scenes.removeActor(run.scene, npc);
  }

  function clearMonsters(run) {
    for (const npc of [...run.monsters.keys()]) removeMonster(run, npc);
  }

  holdSceneClicks(api, (player) => runs.get(player)?.walking === true);
  api.onCustomEvent("player:world-input", clicked);
  api.onInterfaceActionClick(continued);

  return {
    Scenes, FAST, DRIFT, REGION_READY, runOf, busy, setVarbit, overlay, fade, closeOverlay, enter, leave, inRoom, play, closeBox, held, again, box, me, say, cinematic, lock, hold,
    filmIn, filmOut, walkPlayer, endWalk, stroll, chatUp, camera, look, move, sound, areaSound, music, jingle, anim, actor, monster, metaOf,
    removeMonster, clearMonsters,
  };
}

module.exports = createSoulsBaneScenes;
