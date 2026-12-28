"use strict";

/**
 * Olaf's Quest's timed scenes: the dig, the fall from the walkway, Ulfric's rise and the shorter
 * item-on-object actions. A scene is a list of steps by tick; tick 0 runs on the click itself.
 *
 * The player's own clicks are held while a scene plays: a second dig is ignored (rsprox
 * 5c233a3a07df4e2fa5e7d38ec2bddf4c t2417, t2421), and live marks the player busy.
 * A scene stops, and `cancel` runs, when the player dies, logs out, sets off on a teleport or is moved by something else.
 */
const { taken } = require("../../world/Landing");
const { holdSceneClicks } = require("../QuestScenes");

const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
/** Script 948's cycles, both ways (rsprox 5c233a3a07df4e2fa5e7d38ec2bddf4c, the dig). */
const FADE_CYCLES = 50;
/** `busy`. Only rsprox e8d95320d9fb458fa9a45d11a81be8ae names it; each scene says from which tick to which. */
const BUSY_VARBIT = 12393;

module.exports = function createScenes(api) {
  const { Task, TaskManager, Animation, PlayerSession, Bank } = api.core;
  const playing = new Map();

  const isPlaying = (player) => playing.has(player);

  function setBusy(player, busy) {
    const sender = player.getPacketSender();
    // A replacement bank, modal or teleport clears its own busy flag.
    if (!busy && (player.getInterfaceId() === Bank.MAIN_INTERFACE_ID || sender.isBusyModal() || player.isTeleportingReturn())) return;
    sender.sendVarbit(BUSY_VARBIT, busy ? 1 : 0);
  }
  /** Player -> while what holds they are busy outside a scene. */
  const busyWith = new Map();
  const holdMusic = (player, held) => player.setAttribute(PlayerSession.MUSIC_HOLD_ATTRIBUTE, held);

  function end(player, scene) {
    playing.delete(player);
    scene.task.stop();
    // A death or a teleport holds the player now, and lets go of them itself.
    if (!taken(player)) player.getMovementQueue().setBlockMovement(false);
    if (scene.isBusy) setBusy(player, false);
    if (scene.music) holdMusic(player, false);
  }

  function cancel(player, logout = false) {
    const scene = playing.get(player);
    if (!scene) return;
    end(player, scene);
    scene.cancel?.(logout);
  }

  /** Lets go of a player whose `busyWhile` no longer holds. */
  function freeBusy(player) {
    if (!busyWith.has(player) || (player.isRegistered() && busyWith.get(player)())) return;
    busyWith.delete(player);
    if (playing.get(player)?.isBusy !== true) setBusy(player, false);
  }

  /** Marks the player busy from now, or from the next tick with `soon`, for as long as `holds()`: a box, a window. */
  function busyWhile(player, holds, soon = false) {
    if (!soon) {
      busyWith.set(player, holds);
      setBusy(player, true);
    }
    const task = new Task(1, {}, false);
    task.execute = () => {
      if (soon && holds()) {
        busyWith.set(player, holds);
        setBusy(player, true);
      }
      soon = false;
      if (busyWith.get(player) === holds) freeBusy(player);
      if (busyWith.get(player) !== holds) task.stop();
    };
    TaskManager.submit(task);
  }

  /**
   * Plays `steps` ({ [tick]: function }) from now. `busy`: the ticks live marks the player busy from and to.
   * `music`: the song of where the scene takes the player waits until it ends.
   */
  function play(player, steps, { cancel: onCancel = null, busy = null, music = false } = {}) {
    if (playing.has(player) || taken(player) || player.getForceMovement?.() != null) return;
    const last = Math.max(...Object.keys(steps).map(Number), busy?.[1] ?? 0);
    const scene = { cancel: onCancel, tick: 0, clicked: false, isBusy: false, music, forced: null, serial: player.getTeleportSerial(), task: new Task(1, player, false) };
    const step = () => {
      if (scene.tick === busy?.[0]) {
        scene.isBusy = true;
        setBusy(player, true);
      }
      if (scene.tick >= last) end(player, scene); // first, so the last step can walk the player
      steps[scene.tick]?.();
      scene.serial = player.getTeleportSerial(); // a step may move the player itself
      scene.forced = player.getForceMovement?.() ?? null;
    };
    scene.task.execute = () => {
      if (playing.get(player) !== scene) {
        scene.task.stop();
        return;
      }
      const forced = player.getForceMovement?.() ?? null;
      if (!player.isRegistered() || taken(player) || (forced !== null && forced !== scene.forced) || player.getTeleportSerial() !== scene.serial) {
        cancel(player);
        return;
      }
      scene.tick++;
      step();
    };
    playing.set(player, scene);
    player.getMovementQueue().setBlockMovement(true).reset();
    if (music) holdMusic(player, true);
    step();
    if (playing.get(player) === scene) TaskManager.submit(scene.task);
  }

  function fade(player, out) {
    const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
    player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args }],
    });
  }

  const closeFade = (player) => player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);

  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);

  const animate = (player, id) => player.performAnimation(new Animation(id));

  const stopAnimation = (player) => player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);

  /** A click on something, on the tick a scene begins: live answers it when the scene is over (the fall). */
  function noteClick({ player, packet }) {
    const scene = playing.get(player);
    if (scene?.tick === 0 && packet?.type !== "move") scene.clicked = true;
  }

  /** Whether the player clicked something as their scene began. */
  const clicked = (player) => playing.get(player)?.clicked === true;

  api.onCustomEvent("player:world-input", noteClick);
  holdSceneClicks(api, isPlaying, (player) => cancel(player));

  return { play, cancel, isPlaying, clicked, busyWhile, freeBusy, fade, closeFade, sound, animate, stopAnimation };
};
