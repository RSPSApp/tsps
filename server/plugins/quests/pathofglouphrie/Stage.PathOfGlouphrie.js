/** Bolrie's diary and the machine share the final scene's logout recovery. */
const { stageFor } = require("../eyesofglouphrie/Stage.EyesOfGlouphrie");
const { createQuestScenes, holdSceneClicks, playsOwnSong } = require("../QuestScenes");
const { gone } = require("../../world/ScopedTalks");
const { sceneLayers, holds, OVERLAY_ATMOSPHERE_UID } = require("../../world/AtmosphereOverlay");
const { CHATBOX_TARGET, rememberMount, covered } = require("./Talk.PathOfGlouphrie");
const { EXIT_ATTRIBUTE } = require("./FinalScene.PathOfGlouphrie");

const NORTH = [0, 10], SOUTH = [0, -10], WEST = [-10, 0], EAST = [10, 0];
const OVERLAY_FADE_SCRIPT = 7057, COPY_SIZE = 13;
const THOUGHT = "<col=000080>";
const MINIMAP_STATE_VARBIT = 6719, BUSY_VARBIT = 12393;
/** fov_clamp and draw_distance_max_override; option_hide_rooftops_override is the scene's own (rsprox.com 2325d95e t3956). */
const VIEW_VARBITS = [[4606, 3], [18141, 1]], HIDE_ROOFS_VARBIT = 17775;
/** settings_set_draw_distance and settings_apply_remove_roof: the client reads the view varbits in these. */
const VIEW_SCRIPTS = [6021, 7917];

function createPathStage(api) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Graphic, ObjectManager, PlayerSession, StatementDialogue, Task, TaskManager } = api.core;
  const stage = stageFor(api);
  const Scenes = createQuestScenes(api, { recoveryAttribute: EXIT_ATTRIBUTE, ownHold: true });
  const runs = new WeakMap(), busy = new WeakMap();
  const musicHold = PlayerSession?.MUSIC_HOLD_ATTRIBUTE;
  const absent = (player) => gone(player) || player.isLeavingWorld?.();
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 1, delay);
  const animate = (mobile, id) => mobile.performAnimation(new Animation(id));

  function song(run, id) {
    api.emitCustomEvent("music:unlock-track", { player: run.player, trackId: id });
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

  /** The scene's view settings on the client, set and cleared with cutscene_status. */
  function view({ sender, hideRoofs }, on) {
    for (const [varbit, value] of [...VIEW_VARBITS, [HIDE_ROOFS_VARBIT, hideRoofs]]) sender.sendVarbit(varbit, on ? value : 0);
    for (const script of VIEW_SCRIPTS) sender.sendInterfaceScript(script);
  }

  /** The tabs, the map and the camera come back with the player; they stay held until the scene's end. */
  function giveBack(run) {
    const { player, sender, movement } = run;
    if (!run.dark) return;
    run.dark = false;
    if (run.hidden) stage.unseen(player, false);
    view(run, false);
    const held = run.hold === movement.getBlockMovementGeneration?.();
    const ownMap = run.minimap === sender.getMinimapStateWrites?.();
    if (run.ownsCinematic()) {
      Scenes.restoreTabs(player, { keepMagic: true }); // first, or `controls` gives back every tab
      Scenes.controls(player, false, false, { keepMinimap: !ownMap });
    } else if (ownMap) {
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0); // a newer cinematic keeps its own controls
    }
    if (run.camera && run.ownsCamera()) sender.sendCameraReset();
    if (held) run.hold = movement.setBlockMovement(true).getBlockMovementGeneration?.();
  }

  function closeBox(run) {
    const { player, sender } = run;
    sender.closeChatboxFor(run, run.mount);
    if (player.getDialogueManager().getOwner() === run) player.getDialogueManager().reset();
  }

  function releaseMusic({ player }) {
    if (player.getAttribute(musicHold) === true) player.setAttribute(musicHold, null);
  }

  /**
   * busy, from an open window of the quest's to its close or to the end of the scene it starts. Only the varbit, as the bank
   * sends it: setBusyModal would also refuse the answer to a question asked over the window, such as a spell's Configure.
   */
  function claimBusy(player, group) {
    const sender = player.getPacketSender(), claim = busy.get(player);
    if (claim) return void (claim.group = group); // the diary again after a chapter
    if (sender.getVarbit(BUSY_VARBIT)) return;
    sender.sendVarbit(BUSY_VARBIT, 1);
    busy.set(player, { group, write: sender.getBusyWrites?.() });
  }

  /** Closes the window for a scene, which then keeps busy. */
  function closeForScene(player, close) {
    const claim = busy.get(player);
    if (claim) claim.group = null;
    close();
  }

  /** A newer write is somebody else's, and stays. */
  function endBusy(player) {
    const sender = player.getPacketSender(), claim = busy.get(player);
    if (!claim) return;
    busy.delete(player);
    if (claim.write === sender.getBusyWrites?.()) sender.sendVarbit(BUSY_VARBIT, 0);
  }

  /** The window was closed, or another took its place. */
  function windowChanged({ player }) {
    const group = busy.get(player)?.group;
    if (group && player.getInterfaceId() !== group) endBusy(player);
  }

  function release(run) {
    const { movement } = run;
    closeBox(run);
    giveBack(run);
    if (run.scored) releaseMusic(run);
    if (run.hold === movement.getBlockMovementGeneration?.()) movement.setBlockMovement(false);
    if (busy.get(run.player)?.group === null) endBusy(run.player); // not if `done` has opened the window again
  }

  function finish(run, complete = false) {
    const { player } = run;
    if (runs.get(player) !== run) return;
    runs.delete(player);
    TaskManager.cancelTasks(run);
    if (Scenes.get(player) === run.scene && run.scene) leave(run);
    if (!complete) run.layers.close();
    if (complete) run.done?.(player);
    release(run); // after `done`, which may open the next window in the same tick
    if (!complete) run.cut?.(player);
  }

  function stop(player) {
    const run = runs.get(player);
    if (run) finish(run);
  }
  /** The copy goes some other way than `leave`: a teleport, a death, a logout. */
  function copyEnds(player) {
    if (runs.get(player)?.scene) stop(player);
  }
  function logout({ player }) {
    stop(player);
    endBusy(player);
  }
  const held = (player) => runs.has(player);
  holdSceneClicks(api, held);
  api.onPlayerLogout(logout);
  api.onCustomEvent("interface:opened", windowChanged);
  api.onCustomEvent("interface:closed", windowChanged);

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
    if (absent(player) || movement.isMovementBlocked() || player.getAttribute(musicHold) || covered(player)) {
      endBusy(player);
      return cut?.(player);
    }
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

  function* arrive(run, { name, zone, bounds, at, music, hideRoofs = 1 }) {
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
    run.hideRoofs = hideRoofs;
    view(run, true);
    run.hold = run.movement.getBlockMovementGeneration?.();
    player.setAttribute(musicHold, true);
    run.scored = true;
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
    giveBack(run);
    if (inside && !player.isTeleportingReturn?.()) player.moveTo(run.at.clone());
    run.serial = player.getTeleportSerial();
  }

  /** Back where the scene began, towards what they used there. The caller's script goes on with the player still held. */
  function* depart(run, music, direction) {
    yield 2;
    leave(run);
    turn(run.player, direction);
    yield 1;
    song(run, music);
    yield 1;
    run.layers.close();
    closeBox(run);
    releaseMusic(run);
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
    claimBusy, closeForScene, play, arrive, depart, camera, fade, overlay, fadeOverlay, actor, turn, sound, animate, setLoc, animateLoc, clearLoc, graphic,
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
