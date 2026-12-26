/**
 * The quest's held scenes: the sculpture's camera, both casts of the animate rock scroll, and the landing lights' switch. Live
 * marks the player busy through each (varbit 12393: fc1f7ab9 t2780-t2788, c5626bac t22-t33, 7f3bb30e t2959-t2990) and drops
 * the clicks made meanwhile (fc1f7ab9 t2780-t2788, 7f3bb30e t3915, t3980); here they stand still and their clicks do nothing
 * until it lets go (`holdSceneClicks`).
 *
 * A scene has the player only while they are where it began: a teleport, a death, a logout, a forced move or anything else that
 * moves them ends it there, and none of its later steps play. So does another's chatbox, of whatever kind, or a window opened
 * over it (Talk.OneSmallFavour.js), which stays; once it has a chat of its own (`speak`) it needs that one open. Either way `ended` tidies up what the
 * scene started. What the player keeps is the stage they had. Ours: no public recording leaves one of them early.
 */
const { taken } = require("../../world/Landing");
const { free, closeOwn } = require("./Talk.OneSmallFavour");
const { holdSceneClicks } = require("../QuestScenes");

module.exports = function attachScenes(api, osf) {
  const { TaskManager, CountdownTask, ActionDialogue, DialogueChainBuilder, PlayerDialogue } = api.core;
  const BUSY_VARBIT = 12393;
  const CHATSHOCK = 571; // chatshock1 (t5451)
  /** Player -> the scene that has them: { hold, ended, owner, spoken }. */
  const scenes = new WeakMap();

  const inScene = (player) => scenes.has(player);

  /**
   * `ended(player, early)` runs once, however the scene ends. `walks`: the player is still on a walk the scene gave
   * them. `keepsRoute`: the walk they were on goes on once the scene is over.
   */
  function start(player, ended = null, { walks = false, keepsRoute = false } = {}) {
    stop(player);
    const scene = { ended, owner: {}, spoken: false };
    scene.hold = osf.holds.begin(player, { owner: scene.owner, ended: () => { if (scenes.get(player) === scene) stop(player); }, keeps: () => chatOn(player, scene) });
    scenes.set(player, scene);
    const busy = () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    if (keepsRoute) later(player, scene, 1, busy); // sculpture: one tick after the camera starts (fc1f7ab9 t2780)
    else busy();
    if (!keepsRoute) player.getMovementQueue().reset();
    if (!walks) still(player);
    return scene;
  }

  function still(player) {
    player.getMovementQueue().setBlockMovement(true);
  }

  /** Whether a scene that has spoken still has its own chat. */
  const chatOn = (player, scene) => !scene.spoken || player.getPacketSender().getChatboxOwner() === scene.owner
    || player.getDialogueManager().getOwner() === scene.owner;

  /** A step `ticks` on, if the scene is still on. */
  function later(player, scene, ticks, step) {
    TaskManager.submit(new CountdownTask(scene, ticks, () => {
      if (scenes.get(player) !== scene) return;
      if (!osf.holds.lost(scene.hold)) step();
      else stop(player);
    }));
  }

  /** The chat now open is the scene's own; without one yet, none is. */
  function speak(player, scene) {
    scene.owner = scene.hold.owner = player.getDialogueManager().getOwner();
    scene.spoken = true;
  }

  /** A player line the player cannot continue (the first cast's shocked lines, t5451-5452), said overhead as well. */
  function held(player, scene, text) {
    scene.spoken = true;
    player.forceChat(text);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, {
      execute: () => player.getPacketSender().withChatboxOwner(scene.owner, () => new PlayerDialogue(0, text, CHATSHOCK).sendHeld(player)),
    }, true)), scene.owner);
  }

  /** Ends the scene: a death or a teleport keeps the player still itself. */
  function stop(player, early = true, logout = false) {
    const scene = scenes.get(player);
    if (!scene) return;
    scenes.delete(player);
    if (!logout && player.isRegistered?.() !== false) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    osf.holds.finish(scene.hold);
    if (early && scene.spoken) closeOwn(player, scene.owner);
    if (!taken(player)) player.getMovementQueue().setBlockMovement(false);
    scene.ended?.(player, early);
  }

  holdSceneClicks(api, inScene, stop);
  osf.chain("onLogout", (player) => stop(player, true, true));

  osf.scenes = { start, still, later, speak, held, stop, inScene, free, of: (player) => scenes.get(player) };
};
