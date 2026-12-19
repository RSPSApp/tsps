/**
 * A Soul's Bane's rooms and cut scenes. A `run` is one trip down the rift: one private scene that moves from room to
 * room (Scenes.swap, as live rebuilds its region), with the monsters of the room it is in. Scenes are scripts: a
 * generator yields a number of ticks to wait, or a step (`box`, `say`, `release`) that resumes it on the
 * player's continue. A script dies with its run, or when another one starts.
 */
const { createQuestScenes } = require("../QuestScenes");
const CameraShake = require("../../interface/CameraShake.plugin");
const { BOUNDS, NPC, SILENCE, SURFACE, VARBIT } = require("./Common.SoulsBane");

const EXIT_ATTRIBUTE = "souls-bane:scene-exit";
const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds
const MESSAGE_BOX_CONTINUE = (229 << 16) | 4;
const PAUSE_BUTTON = 1;
const SOUND_RANGE = 10;
const FAST = { rate: 232, rate2: 100 };
const DRIFT = { rate: 4, rate2: 4 };

function createSoulsBaneScenes(api, ctx) {
  const {
    ActionDialogue, Animation, CacheDefinitions, ChatType, DialogueChainBuilder, Location, NpcDialogue, PlayerDialogue, StatementDialogue,
  } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  /** player -> { player, scene, room, monsters: Map(npc -> meta), script, cinematic, locked } */
  const runs = new Map();

  // ==========================================================================
  // The run
  // ==========================================================================

  const runOf = (player) => runs.get(player) ?? null;

  /** Whether a click has to wait: a cut scene or a dark hole has the player. */
  const busy = (run) => run.cinematic || run.locked;

  function setVarbit(player, id, value) {
    player.getPacketSender().sendVarbit(id, value | 0);
  }

  /** Puts the player in `room`: their first one opens the scene, the next ones replace its copy. */
  function enter(player, room, at = room.at) {
    let run = runs.get(player);
    player.getCombat().reset();
    if (!run) {
      run = { player, scene: null, room, monsters: new Map(), script: null, cinematic: false, locked: false };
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
   * player clicks one (issue 8179).
   */
  function aggression(run, npc) {
    if (busy(run)) return false;
    return metaOf(npc)?.kind === "tolna" ? true : null;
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
    const filmed = run.cinematic;
    run.cinematic = run.locked = false;
    ctx.roomLeft(player);
    if (logout) return;
    if (filmed) cinematicState(player, false);
    Scenes.closeFade(player);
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

  // ==========================================================================
  // Scripts
  // ==========================================================================

  function play(run, steps) {
    const script = {};
    run.script = script;
    const advance = () => {
      if (run.script !== script || runs.get(run.player) !== run) return;
      const { value, done } = steps.next();
      if (done) {
        if (run.script === script) run.script = null;
      } else if (typeof value === "number") {
        Scenes.later(run.scene, value, advance);
      } else {
        ask(run, script, value, advance);
      }
    };
    advance();
  }

  /**
   * Puts a line up and waits for its continue. A click elsewhere closes any chatbox. In a cut scene "you'll teleport
   * out and be forced to go through them again" (Wiki); outside one the player just walks off, and the script ends.
   */
  function ask(run, script, show, advance) {
    let answered = false;
    const resume = () => {
      if (answered) return;
      answered = true;
      advance();
    };
    const waiting = () => !answered && run.script === script && runs.get(run.player) === run;
    const watch = () => {
      if (!waiting()) return;
      if (!run.player.getDialogueManager().isActive()) {
        run.script = null;
        if (run.cinematic) leave(run.player);
        return;
      }
      Scenes.later(run.scene, 1, watch);
    };
    show(resume);
    Scenes.later(run.scene, 1, watch);
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  /** Shows `entry` and resumes the script on its continue, the box closing first. */
  function continuable(player, entry, resume) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(entry)
      .add(new ActionDialogue(1, { execute: () => { closeChat(player); resume(); } })));
  }

  /** A message box with no continue: the recording's timed lines, and its empty box under a fade. */
  function held(run, text = "") {
    run.heldText = text;
    run.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(run.player, text, false) }, true)
    ));
  }

  /** The message box already on screen, which only gains its continue: nothing is said twice. */
  class ReleasedBox extends StatementDialogue {
    send(player) {
      player.getPacketSender()
        .sendString("Click here to continue", MESSAGE_BOX_CONTINUE)
        .sendInterfaceFlagsRange(MESSAGE_BOX_CONTINUE, -1, -1, PAUSE_BUTTON);
    }
  }

  /** Step: the held line on screen gets its continue. */
  const release = (run) => (resume) => {
    if (run.player.getPacketSender().getChatboxGroupId() < 0) leave(run.player); // clicked away while it was held
    else continuable(run.player, new ReleasedBox(0, run.heldText), resume);
  };

  /** Step: a message box to click through. */
  const box = (run, text) => (resume) => continuable(run.player, new StatementDialogue(0, text), resume);

  /** Step: the player's own line. */
  const me = (run, text, head) => (resume) => continuable(run.player, new PlayerDialogue(0, text, head), resume);

  /** Step: an actor's line, over their head as well (`over` where the two differ). */
  const say = (run, actor, name, text, head, over = text) => (resume) => {
    actor?.forceChat(over);
    continuable(run.player, new NpcDialogue(0, actor?.getId?.() ?? NPC.TOLNA_YOUNG, text, name, head), resume);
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
    sendVar(player, "varbit", "fov_clamp", on ? 3 : 0);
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
    cinematicState(run.player, on);
  }

  /** Holds the player still with the minimap dark (a dark hole, a door that leads nowhere). */
  function lock(run, on) {
    run.locked = on;
    Scenes.controls(run.player, on);
  }

  /** Steps: fade out under an empty box, then the next region with the cut scene on. */
  function* filmIn(run, room, at) {
    run.player.getMovementQueue().reset().setBlockMovement(true);
    run.locked = true;
    held(run);
    Scenes.fade(run.player, true);
    yield 3;
    enter(run.player, room, at);
    run.locked = false;
    cinematic(run, true);
    held(run);
  }

  /** Steps: fade out, then the room again and, a tick later, the controls and the light back. */
  function* filmOut(run, room, at) {
    held(run);
    Scenes.fade(run.player, true);
    yield 3;
    enter(run.player, room, at);
    yield 1;
    closeChat(run.player);
    cinematic(run, false);
    Scenes.fade(run.player, false);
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
    run.player.getPacketSender().sendJingle(id);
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

  return {
    Scenes, FAST, DRIFT, runOf, busy, setVarbit, enter, leave, inRoom, play, closeChat, held, release, box, me, say, cinematic, lock,
    filmIn, filmOut, camera, look, move, sound, areaSound, music, jingle, anim, actor, monster, metaOf, removeMonster, clearMonsters,
  };
}

module.exports = createSoulsBaneScenes;
