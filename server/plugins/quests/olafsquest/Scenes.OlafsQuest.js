"use strict";

/**
 * Olaf's Quest's timed scenes: the dig, the fall from the walkway, Ulfric's rise and the shorter
 * item-on-object actions. A scene is a list of steps by tick; tick 0 runs on the click itself.
 *
 * The player's own clicks are held while a scene plays (ours: the recordings show no clicks in one).
 * A scene stops, and `cancel` runs, when the player dies, logs out or is moved by something else.
 */
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
/** Script 948's cycles, both ways (rsprox 5c233a3a07df4e2fa5e7d38ec2bddf4c, the dig). */
const FADE_CYCLES = 50;

module.exports = function createScenes(api) {
  const { Task, TaskManager, StatementDialogue, ActionDialogue, DialogueChainBuilder, Animation } = api.core;
  const playing = new Map();

  const isPlaying = (player) => playing.has(player);

  function end(player, scene) {
    playing.delete(player);
    scene.task.stop();
    player.getMovementQueue().setBlockMovement(false);
  }

  function cancel(player) {
    const scene = playing.get(player);
    if (!scene) return;
    end(player, scene);
    scene.cancel?.();
  }

  /** Plays `steps` ({ [tick]: function }) from now. */
  function play(player, steps, { cancel: onCancel = null } = {}) {
    if (playing.has(player)) return;
    const last = Math.max(...Object.keys(steps).map(Number));
    const scene = { cancel: onCancel, serial: player.getTeleportSerial(), task: new Task(1, player, false) };
    let tick = 0;
    const step = () => {
      if (tick >= last) end(player, scene); // first, so the last step can walk the player
      steps[tick]?.();
      scene.serial = player.getTeleportSerial(); // a step may move the player itself
    };
    scene.task.execute = () => {
      if (playing.get(player) !== scene) {
        scene.task.stop();
        return;
      }
      if (!player.isRegistered() || player.getHitpoints() <= 0 || player.getTeleportSerial() !== scene.serial) {
        cancel(player);
        return;
      }
      tick++;
      step();
    };
    playing.set(player, scene);
    player.getMovementQueue().setBlockMovement(true).reset();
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

  /** A plain text box; `then` runs once the player continues past it. */
  function textBox(player, text, then = null) {
    const chain = new DialogueChainBuilder().add(new StatementDialogue(0, text));
    if (then) {
      chain.add(new ActionDialogue(1, {
        execute() {
          player.getDialogueManager().reset();
          player.getPacketSender().sendInterfaceRemoval();
          then();
        },
      }));
    }
    player.getDialogueManager().startDialogues(chain);
  }

  api.onCustomEvent("player:world-input", (event) => {
    if (playing.has(event.player)) event.handled = true;
  });

  return { play, cancel, isPlaying, fade, closeFade, sound, animate, stopAnimation, textBox };
};
