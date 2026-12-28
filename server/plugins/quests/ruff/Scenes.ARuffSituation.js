"use strict";

/**
 * A Ruff Situation's scenes: the dark the goblins leave in.
 * The ticks, tiles, camera, sounds and animations are the two recordings' (docs/quests/a-ruff-situation/README.md).
 *
 * A scene holds its player until it lets them go. A death, a teleport, any other move, a logout, or another chatbox or window
 * over its own ends it there (`breakOff`), with nothing of it left on the player and the quest where it can be taken up again.
 * Ours: no public recording leaves a scene of this quest while it holds the player.
 */
const { onTheWay } = require("../../world/Landing");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const BUSY_VARBIT = 12393;

const GOBLINS_GONE = 4, GOBLINS_TALK = 6;
/** The goblins' leaving: a dark with no place of its own. */
const GOBLINS = "goblins";

/**
 * `talk`: the quest's talks. `on`: what the quest does: `goblinsGone(player)`, and `broken(player, name, logout)` when a scene has
 * lost its player.
 */
module.exports = function createScenes(api, talk, on) {
  const { ActionDialogue, Bank, DialogueChainBuilder, StatementDialogue, Task, TaskManager } = api.core;
  /** Player -> the scene that holds them. */
  const held = new WeakMap();
  const Quest = createQuestScenes(api, { ownHold: true });
  const { later } = Quest;

  function fade(player, scene, out, cycles) {
    // mountSubInterface emits interface:opened synchronously, before it returns the new handle.
    scene.fade = undefined;
    scene.fade = Quest.fade(player, out, cycles);
  }

  /** Whether the chatbox is another's, or a window is over it. */
  function displaced(player, scene) {
    const sender = player.getPacketSender();
    const fade = scene.fade && sender.getSubInterfaceAt(scene.fade.targetUid);
    // A light expires on its own. A newer mount at the same target belongs to someone else.
    return (fade && fade !== scene.fade) || talk.covered(player) || (sender.getChatboxGroupId() >= 0 && !scene.owners.has(sender.getChatboxOwner()));
  }

  const lost = (player, scene) => !talk.settled(player) || !scene.here() || displaced(player, scene);

  /** Whether a scene has the player; one that has lost them ends here. */
  function holding(player) {
    const scene = held.get(player);
    if (!scene) return false;
    if (!lost(player, scene)) return true;
    breakOff(player);
    return false;
  }

  /** The scene's own hold on the player's movement; one that anything else takes afterwards is not the scene's to let go. */
  function claim(player, scene) {
    player.getMovementQueue().setBlockMovement(true);
    Quest.adopt(player);
    scene.hold = player.getMovementQueue().getBlockMovementGeneration();
  }

  function notBusy(player, sender) {
    // A bank sets its interface before it opens and writes busy after.
    if (!sender.isBusyModal() && !player.isTeleportingReturn() && player.getInterfaceId() !== Bank.MAIN_INTERFACE_ID) sender.sendVarbit(BUSY_VARBIT, 0);
  }

  /**
   * Everything the scene has on the player, off. A death or a teleport has taken a hold of its own by then, and keeps it; a
   * forced move has not.
   */
  function letGo(player, scene) {
    const own = player.getMovementQueue().getBlockMovementGeneration() === scene.hold, untargetable = player.isUntargetable();
    held.delete(player);
    Quest.controls(player, false);
    if (!own && untargetable) player.setUntargetable(true);
    notBusy(player, player.getPacketSender());
  }

  function breakOff(player, logout = false) {
    const scene = held.get(player);
    if (!scene) return;
    held.delete(player);
    TaskManager.cancelTasks(scene);
    talk.stop(player);
    closeBlank(player, scene);
    if (scene.fade) player.getPacketSender().closeSubInterfaceMount(scene.fade);
    letGo(player, scene);
    on.broken(player, scene.name, logout);
  }

  /** The empty chatbox of the scene's dark moments. */
  function blank(player, scene) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => player.getPacketSender().withChatboxOwner(scene.owner, () => StatementDialogue.send(player, "", false)) }, true)), scene.owner);
  }

  /** Holds the player for a scene of `name`, in the dark from now on. `talking`: the owner of the talk it interrupts; any other chat goes. */
  function hold(player, name, talking) {
    const owner = Object.freeze({});
    const scene = { name, owner, owners: new Set([owner, ...(talking ? [talking] : [])]), cast: new Map(), here: onTheWay(player) };
    if (!talking) {
      talk.stop(player);
      blank(player, scene);
    }
    held.set(player, scene);
    player.getMovementQueue().reset();
    claim(player, scene);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    fade(player, scene, true);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, scene, false); }
      execute() { if (held.get(player) !== scene || !holding(player)) this.stop(); }
    })());
    return scene;
  }

  const closeBlank = (player, scene) => talk.close(player, scene.owner);

  /** The goblins go in the dark: their tiles are empty four ticks in, and the talk goes on two ticks after that. */
  function goblinsLeave(event, eligible) {
    const { player } = event, owner = player.getDialogueManager().getOwner();
    event.wait = (resume) => {
      const scene = hold(player, GOBLINS, owner);
      function ready(gone) {
        if (held.get(player) !== scene || !holding(player)) return false;
        if (eligible(gone)) return true;
        breakOff(player);
        return false;
      }
      later(scene, GOBLINS_GONE, () => {
        if (!ready(false)) return;
        on.goblinsGone(player);
        fade(player, scene, false);
      });
      later(scene, GOBLINS_TALK, () => {
        if (!ready(true)) return;
        if (scene.fade) player.getPacketSender().closeSubInterfaceMount(scene.fade);
        letGo(player, scene);
        resume();
      });
    };
  }

  function check({ player }) {
    const scene = held.get(player);
    if (scene && displaced(player, scene)) breakOff(player);
  }

  /** A level gained as a scene begins is announced once it is over. */
  function holdLevelUp(request) {
    if (request.player && held.has(request.player)) request.hold = true;
  }

  function register() {
    holdSceneClicks(api, holding, (player) => breakOff(player));
    api.onCustomEvent("interface:opened", check);
    api.onCustomEvent("player:input", check);
    api.onCustomEvent("skill-level-up:hold", holdLevelUp);
  }

  return { goblinsLeave, breakOff, in: (player) => held.has(player), register };
};
