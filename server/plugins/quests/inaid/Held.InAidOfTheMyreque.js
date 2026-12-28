/**
 * In Aid of the Myreque: the moments live holds the player (its `busy` varbit is 1 and a walk click only clears the map
 * flag: rsprox.com f46dc501 ticks 3572-3579, the camera on the cellar's plaque): the camera scenes, the fades, the
 * furnace catching, Castle Drakan and the way to the swamp.
 *
 * One hold per player. Its steps run while the player is alive, unmoved but by the scene itself, and still has the
 * scene's own box or window on screen. A death, a teleport, a forced move, a logout, another box, a window or a prompt ends it
 * there: its queued steps go, `undo` puts back what it changed, and what came instead is left alone. Ours: no public
 * recording breaks one of them off.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { gone, staying, windowsOf, covered, displaced, MODAL_TYPES } = require("./Talk.InAidOfTheMyreque");

const BUSY = 12393; // busy: 1 while the scene has the player

/** `Talk`: the quest's talks, which a scene's own move carries along. */
function createHeld(api, Talk) {
  const { ActionDialogue, CountdownTask, DialogueChainBuilder, Task, TaskManager } = api.core;
  const Scenes = createQuestScenes(api);
  /** player -> the hold under way. */
  const holds = new WeakMap();

  /**
   * Starts a hold, or gives null while another one (not yet `free`), a death or a teleport has the player. `undo(logout)` runs when it is
   * broken off, not when it finishes.
   */
  function begin(player, undo = null) {
    if (gone(player)) return null;
    const before = holds.get(player);
    if (before && !before.free) return null;
    if (before) breakOff(before);
    const hold = { player, undo, still: staying(player), owner: null, free: false, fade: null, alone: false, before: windowsOf(player) };
    holds.set(player, hold);
    player.getPacketSender().sendVarbit(BUSY, 1);
    player.getMovementQueue().reset();
    const watch = new Task(1, hold);
    watch.execute = () => {
      if (holds.get(player) !== hold) return watch.stop();
      if (!goesOn(hold)) breakOff(hold);
    };
    TaskManager.submit(watch);
    return hold;
  }

  const sender = (hold) => hold.player.getPacketSender();

  /**
   * Whether the scene's own box is still the one on screen, with no window over it. A scene that has put its box away (`alone`)
   * has only its own window (`window`); one that never had any is not broken by what else opens.
   */
  function intact(hold) {
    const { player, owner } = hold;
    if (!owner && !hold.alone) return true;
    if (covered(player, hold.before)) return false;
    if (!owner) return !displaced(player, null);
    return player.getDialogueManager().getOwner() === owner && !displaced(player, owner);
  }

  const goesOn = (hold) => holds.get(hold.player) === hold && hold.still() && intact(hold);

  /** A step of the scene, `ticks` from now. */
  function step(hold, ticks, run) {
    TaskManager.submit(new CountdownTask(hold, ticks, () => {
      if (holds.get(hold.player) !== hold) return;
      if (goesOn(hold)) run(hold.player);
      else breakOff(hold);
    }));
  }

  /** After the scene has moved the player itself. */
  function moved(hold) {
    hold.still = staying(hold.player);
    Talk.carried(hold.player);
  }

  /** A box of the scene's own without a continue: `draw` sends it. */
  function show(hold, draw) {
    const token = {};
    hold.owner = token;
    hold.alone = false;
    const line = new ActionDialogue(0, { execute: () => sender(hold).withChatboxOwner(token, draw) }, true);
    hold.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line), token);
  }

  /** A talk or a box chain the scene goes on with: `start` opens it with an owner of its own. */
  function follow(hold, start) {
    hold.owner = null;
    start();
    hold.owner = hold.player.getDialogueManager().getOwner() ?? null;
    hold.alone = false;
  }

  /** Lets the player go while the scene's last box stays up: `undo` then runs once that box closes, however it does. */
  function free(hold) {
    hold.free = true;
    sender(hold).sendVarbit(BUSY, 0);
  }

  /** Takes the scene's own box away while the scene goes on, or notes that the player has continued it. */
  function clear(hold) {
    const { owner } = hold;
    hold.owner = null;
    hold.alone = true;
    if (owner) Talk.closeOwn(hold.player, owner);
  }

  /** Opens a window of the scene's own. */
  function window(hold, group) {
    hold.before.push(group);
    sender(hold).sendInterface(group);
  }

  /** Fades out, to black until `fade(hold, false)` or the end of the hold; a fade in takes itself off the screen. */
  function fade(hold, out) {
    const mount = Scenes.fade(hold.player, out);
    hold.fade = out ? mount : null;
  }

  function close(hold) {
    holds.delete(hold.player);
    TaskManager.cancelTasks(hold);
  }

  /** The scene is over; `box: true` closes its own box too. */
  function finish(hold, { box = false } = {}) {
    if (holds.get(hold.player) !== hold) return;
    close(hold);
    sender(hold).sendVarbit(BUSY, 0);
    if (box && hold.owner) Talk.closeOwn(hold.player, hold.owner);
  }

  function breakOff(hold, logout = false) {
    if (holds.get(hold.player) !== hold) return;
    close(hold);
    if (!logout) {
      if (!hold.free) sender(hold).sendVarbit(BUSY, 0);
      if (hold.owner) Talk.closeOwn(hold.player, hold.owner);
      if (hold.fade) sender(hold).closeSubInterfaceMount(hold.fade);
    }
    hold.undo?.(logout);
  }

  const get = (player) => holds.get(player) ?? null;
  const inScene = (player) => holds.has(player) && !holds.get(player).free;

  /** Release the hold before the next click, even an Escape on the same tick as a bank open. */
  function windowOpened({ player, type }) {
    const hold = holds.get(player);
    if (hold && MODAL_TYPES.has(type) && !intact(hold)) breakOff(hold);
  }

  /** Check before the prompt's answer clears its action. Leave the packet to the new box. */
  function answered({ player, packet }) {
    const hold = holds.get(player);
    if (hold && (packet?.type === "dialogue_continue" || sender(hold).hasInputPrompt()) && !goesOn(hold)) breakOff(hold);
  }

  api.onCustomEvent("interface:opened", windowOpened);
  api.onCustomEvent("player:input", answered);
  holdSceneClicks(api, inScene, (player) => breakOff(holds.get(player)));
  api.onPlayerLogout(({ player }) => { if (player && holds.has(player)) breakOff(holds.get(player), true); });

  return { begin, step, moved, show, follow, clear, window, free, fade, finish, breakOff, get, intact, Scenes };
}

module.exports = { createHeld };
