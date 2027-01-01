/** Bolrie's diary and the machine share the final scene's logout recovery. */
const { stageFor } = require("../eyesofglouphrie/Stage.EyesOfGlouphrie");
const { createQuestScenes, holdSceneClicks, playsOwnSong } = require("../QuestScenes");
const { settleAtShutdown } = require("../QuestShutdown");
const { gone } = require("../../world/ScopedTalks");
const { sceneLayers, holds, OVERLAY_ATMOSPHERE_UID } = require("../../world/AtmosphereOverlay");
const { CHATBOX_TARGET, rememberMount, covered } = require("./Talk.PathOfGlouphrie");
const { EXIT_ATTRIBUTE } = require("./FinalScene.PathOfGlouphrie");

const NORTH = [0, 10], SOUTH = [0, -10], WEST = [-10, 0], EAST = [10, 0];
const OVERLAY_FADE_SCRIPT = 7057, COPY_SIZE = 13;
const THOUGHT = "<col=000080>";
const MINIMAP_STATE_VARBIT = 6719;

function createPathStage(api) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Graphic, ObjectManager, PlayerSession, Server, StatementDialogue, Task, TaskManager } = api.core;
  const stage = stageFor(api);
  const Scenes = createQuestScenes(api, { recoveryAttribute: EXIT_ATTRIBUTE, ownHold: true });
  const runs = new WeakMap();
  const musicHold = PlayerSession?.MUSIC_HOLD_ATTRIBUTE;
  const absent = (player) => gone(player) || player.isLeavingWorld?.() || Server?.isShuttingDown();
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 1, delay);
  const animate = (mobile, id) => mobile.performAnimation(new Animation(id));

  function song(run, id) {
    const session = run.player.getSession();
    if (session.getSongsSent() !== run.songs || playsOwnSong(api, run.player)) return;
    run.sender.sendSong(id);
    run.songs = session.getSongsSent();
  }

  function camera(player, move, look) {
    const run = runs.get(player);
    if (!run.ownsCamera()) return;
    Scenes.camera(player, move, look);
    run.ownsCamera = run.sender.watchCamera();
    run.camera = true;
  }

  function fade(player, out, cycles) {
    const { layers } = runs.get(player);
    if (out) layers.darken(() => Scenes.fade(player, true, cycles));
    else layers.lift(() => Scenes.fade(player, false, cycles));
  }

  function overlay(player, id) {
    const run = runs.get(player);
    if (id === null) return run.layers.close();
    run.layers.show(() => run.picture = run.sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, id, 1));
  }

  function release(run) {
    const { player, sender, movement } = run;
    sender.closeChatboxFor(run, run.mount);
    if (player.getDialogueManager().getOwner() === run) player.getDialogueManager().reset();
    if (run.hidden) stage.unseen(player, false);
    const ownMap = run.minimap === sender.getMinimapStateWrites?.();
    if (run.dark && run.ownsCinematic()) {
      Scenes.restoreTabs(player, { keepMagic: true }); // first, or `controls` gives back every tab
      Scenes.controls(player, false, false, { keepMinimap: !ownMap });
    } else {
      // A newer cinematic keeps its own controls; only what is still this scene's goes back.
      if (run.hold === movement.getBlockMovementGeneration?.()) movement.setBlockMovement(false);
      if (run.dark && ownMap) sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
    }
    if (run.dark) {
      if (run.camera && run.ownsCamera()) sender.sendCameraReset();
      if (player.getAttribute(musicHold) === true) player.setAttribute(musicHold, null);
      run.dark = false;
    }
    run.hold = movement.getBlockMovementGeneration?.();
  }

  function finish(run, complete = false) {
    const { player } = run;
    if (runs.get(player) !== run) return;
    runs.delete(player);
    TaskManager.cancelTasks(run);
    if (Scenes.get(player) === run.scene && run.scene) leave(run);
    if (!complete) run.layers.close();
    if (!run.released) release(run);
    if (complete) run.done?.(player);
    else run.cut?.(player);
  }

  function stop(player) {
    const run = runs.get(player);
    if (run) finish(run);
  }
  /** The copy goes some other way than `leave`: a teleport, a death, a logout. */
  function copyEnds(player) {
    if (runs.get(player)?.scene) stop(player);
  }
  function logout({ player }) { stop(player); }
  const held = (player) => runs.has(player) && !runs.get(player).released;
  holdSceneClicks(api, held);
  api.onPlayerLogout(logout);
  settleAtShutdown(api, stop);

  function interrupted(run) {
    const { player, sender, movement } = run;
    return absent(player) || covered(player) || run.serial !== player.getTeleportSerial()
      || run.force !== player.getForceMovementGeneration?.() || run.hold !== movement.getBlockMovementGeneration?.()
      || run.busy !== sender.getBusyWrites?.() || run.opens !== sender.getInterruptibleInterfaceOpens()
      || (sender.getChatboxGroupId() >= 0 && (sender.getChatboxOwner() !== run || sender.getSubInterfaceAt(CHATBOX_TARGET) !== run.mount))
      || (player.getDialogueManager().isActive() && player.getDialogueManager().getOwner() !== run);
  }

  function show(run, line) {
    const { player, sender } = run;
    const chain = new DialogueChainBuilder();
    if (line) {
      chain.add(line).add(new ActionDialogue(1, { execute() { if (run.line === line) advance(run); } }));
    } else {
      const send = () => sender.withChatboxOwner(run, () => StatementDialogue.send(player, "", false));
      chain.add(new ActionDialogue(0, { execute: send }, true));
    }
    player.getDialogueManager().startDialogues(chain, run);
    rememberMount(run, sender.getSubInterfaceAt(CHATBOX_TARGET));
    run.opens = sender.getInterruptibleInterfaceOpens();
  }

  function advance(run) {
    if (runs.get(run.player) !== run) return;
    if (interrupted(run)) return finish(run);
    const { value, done } = run.script.next();
    if (done) return finish(run, true);
    run.line = typeof value === "number" ? null : value;
    if (!run.line) {
      run.wait = value;
      return;
    }
    // Play redisplays this entry synchronously. A raw replacement never calls redisplay.
    const redisplay = value.redisplay.bind(value);
    value.redisplay = (player) => {
      redisplay(player);
      const manager = player.getDialogueManager();
      if (manager.getOwner() === run && manager.getCurrent() === value && run.sender.getChatboxOwner() === run) {
        run.opens++; // Count only this chatbox open, preserving any unrelated interruption.
        rememberMount(run, run.sender.getSubInterfaceAt(CHATBOX_TARGET));
      }
    };
    show(run, value);
  }

  function play(player, script, { done, cut } = {}) {
    if (runs.has(player) || stage.isPlaying(player)) return;
    const sender = player.getPacketSender(), movement = player.getMovementQueue();
    if (absent(player) || movement.isMovementBlocked() || player.getAttribute(musicHold) || covered(player)) return cut?.(player);
    player.getCombat().reset();
    movement.reset().setBlockMovement(true);
    const run = {
      player, sender, movement, done, cut, at: player.getLocation().clone(), serial: player.getTeleportSerial(),
      hold: movement.getBlockMovementGeneration?.(), force: player.getForceMovementGeneration?.(),
      // Boarding a boat, among others, leaves its finished fade up. The scene opens over whatever was there before it.
      layers: sceneLayers(player, sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID)), ownsCamera: sender.watchCamera(), minimap: sender.getMinimapStateWrites?.(),
      busy: sender.getBusyWrites?.(), opens: sender.getInterruptibleInterfaceOpens(), songs: player.getSession().getSongsSent(),
    };
    runs.set(player, run);
    run.script = script(run);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, run, false); }
      execute() {
        if (runs.get(player) !== run) return this.stop();
        if (interrupted(run)) return finish(run);
        if (run.line) {
          if (!player.getDialogueManager().isActive()) show(run, run.line);
        } else if (--run.wait === 0) advance(run);
      }
    })());
    advance(run);
  }

  function* arrive(run, { name, zone, bounds, at, music }) {
    const { player } = run;
    show(run);
    fade(player, true);
    yield 2;
    run.dark = true;
    Scenes.adopt(player);
    const ownMap = run.minimap === run.sender.getMinimapStateWrites?.();
    Scenes.controls(player, true, true, { keepMinimap: !ownMap });
    if (ownMap) run.minimap = run.sender.getMinimapStateWrites?.();
    run.ownsCinematic = Scenes.watchCinematic(player);
    run.hold = run.movement.getBlockMovementGeneration?.();
    player.setAttribute(musicHold, true);
    const instance = { sourceChunk: zone.map((n) => n - Math.floor(COPY_SIZE / 2)), size: COPY_SIZE };
    const exit = [run.at.getX(), run.at.getY(), run.at.getZ()];
    run.scene = Scenes.open(player, name, bounds, { beforeEnd: copyEnds, ownEnd: true }, { instance, at, exit });
    run.serial = player.getTeleportSerial();
    run.hidden = player.getNpcTransformationId() === -1;
    if (run.hidden) stage.unseen(player, true);
    song(run, music);
  }

  function leave(run) {
    const { player, scene } = run;
    const inside = (scene.area ?? scene.leftArea)?.contains(player.getLocation());
    run.scene = null;
    Scenes.end(player, false, { release: false });
    if (run.camera && run.ownsCamera()) run.sender.sendCameraReset();
    run.camera = false;
    if (inside && !player.isTeleportingReturn?.()) player.moveTo(run.at.clone());
    run.serial = player.getTeleportSerial();
  }

  function* depart(run, music) {
    yield 2;
    leave(run);
    yield 1;
    song(run, music);
    yield 1;
    run.layers.close();
    release(run);
    run.released = true;
    fade(run.player, false);
  }

  /** Script 7057 fades the black layer of such a picture: `out` to black. */
  function fadeOverlay(player, [group, child], out) {
    if (!holds(player, runs.get(player).picture)) return;
    player.getPacketSender().sendClientScript(OVERLAY_FADE_SCRIPT, 0, out ? 255 : 0, 0, out ? 0 : 255, 50, (group << 16) | child);
  }

  /** Turns a mobile to face along [dx, dy] from its own tile. */
  function turn(mobile, [dx, dy]) {
    const at = mobile.getLocation();
    mobile.setPositionToFace(at.clone().add(dx, dy));
  }

  function actor(run, id, at, direction) {
    return Scenes.actor(run.scene, id, at, [at[0] + direction[0], at[1] + direction[1]]);
  }

  /** Puts a loc of the scene's own on its tile, animated if asked. */
  function setLoc(run, [x, y, z = 0], id, { face = 0, type = 10, animation } = {}) {
    const loc = Scenes.loc(run.scene, { id, x, y, z, type, face });
    if (animation !== undefined) animateLoc(run, loc, animation);
    return loc;
  }

  const animateLoc = (run, loc, id) => run.player.getPacketSender().sendObjectAnimation(loc, new Animation(id));
  const clearLoc = (loc) => ObjectManager.deregister(loc, true);

  function graphic(run, id, tile) {
    run.player.getPacketSender().sendGraphic(new Graphic(id), Scenes.tileFor(run.scene, tile));
  }

  return {
    play, arrive, depart, camera, fade, overlay, fadeOverlay, actor, turn, sound, animate, setLoc, animateLoc, clearLoc, graphic,
    Scenes, say: stage.say, holdBox: (run) => show(run),
    thinks: (id, name, text, head) => stage.say(id, name, THOUGHT + text, head),
    walk(run, npc, tiles) {
      tiles.forEach((tile, tick) => {
        const step = () => { if (!interrupted(run) && npc.isRegistered()) Scenes.walk(npc, tile); };
        if (tick) Scenes.later(run, tick, step);
        else step();
      });
    },
    swap(run, instance, at) {
      Scenes.swap(run.scene, instance, at);
      run.serial = run.player.getTeleportSerial();
    },
  };
}

module.exports = { createPathStage, NORTH, SOUTH, WEST, EAST };
