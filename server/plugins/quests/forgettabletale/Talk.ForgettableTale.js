"use strict";

/**
 * Forgettable Tale...'s talks end when their player is taken out of them (moved, teleporting, in a forced move, dead or gone),
 * when another chatbox comes in their place, and when a window, a make menu or a prompt opens over them. What was still to come
 * then does not: no line, no stage, no item. What took the talk's place stays as it is. A walk closes the chat by itself.
 * D t2373 and F t2864 walk away from menu 219. Other interruptions use the same local cancellation rule.
 */
const { taken, onTheWay, aboard } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu included. */
const PAPER_CONTINUE = (229 << 16) | 4;
const CHATBOX_TARGET = (162 << 16) | 568;
const MAKE_MENU = 270;
/** Interface types that take the player's screen; a tab or an overlay is 1. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api, page) {
  const { ActionDialogue, CountdownTask, DialogueChainBuilder, Flag, MultiChatboxPrompt, Task, TaskManager } = api.core;
  /** Player -> their talk: { owner, cancel, here, ended }. */
  const active = new WeakMap();
  /** Player -> the { owner, cancel } of a box that is over, which a make menu has taken the place of. */
  const covered = new WeakMap();

  const settled = (player) => player.isRegistered?.() !== false && !player.isLeavingWorld?.() && !taken(player)
    && player.getForceMovement?.() == null && !player.getUpdateFlag().flagged(Flag.FORCED_MOVEMENT);

  /** Whether the player is still where a talk has them. The steps of a walk clicked before it opened are no way out of it. */
  function here(player) {
    const force = player.getForceMovementGeneration?.(), sameTrip = onTheWay(player), walk = player.getMovementQueue?.();
    let sameTile = null;
    const stopped = () => { if (!sameTile && !(walk?.size() > 0)) sameTile = aboard(player); };
    stopped();
    return () => {
      if (!settled(player) || player.getForceMovementGeneration?.() !== force || !sameTrip()) return false;
      stopped();
      return !sameTile || sameTile();
    };
  }

  const underMakeMenu = (sender) => sender.getSubInterfaceAt?.(CHATBOX_TARGET)?.groupId === MAKE_MENU;

  /** A make menu closes without a word, so what it covered is dropped as soon as anything asks again. */
  function flush(player) {
    const box = covered.get(player);
    if (!box || underMakeMenu(player.getPacketSender())) return;
    covered.delete(player);
    box.cancel();
  }

  /**
   * Shuts the box `owner` has in the chat, with `cancel()`. Under a make menu that would close the menu in its place: the line or
   * menu is dropped there, and the box shut once the make menu is gone.
   */
  function drop(player, owner, cancel) {
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    if (sender.getChatboxOwner() !== owner || !underMakeMenu(sender)) return cancel();
    const box = { owner, cancel };
    covered.set(player, box);
    const clear = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
    manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, clear)), owner);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, box, false); }
      execute() {
        flush(player);
        if (covered.get(player) !== box || player.isRegistered?.() === false) this.stop();
      }
    })());
  }

  /** Whether a window, a make menu or a prompt is up. One that core lets the player act beside (All Settings) is none. */
  function windowUp(player) {
    flush(player);
    const sender = player.getPacketSender(), main = player.getInterfaceId?.() ?? -1;
    if (main > 0 && player.busy()) return true;
    return sender.hasInputPrompt?.() === true || player.getCreationMenu?.() != null
      || (sender.getOpenSubInterfaces?.() ?? []).some(({ groupId, type }) => groupId !== main && groupId !== sender.getChatboxGroupId() && MODAL_TYPES.has(type));
  }

  function over(player, talk) {
    const sender = player.getPacketSender();
    talk.owner ??= player.getDialogueManager().getOwner?.(); // its first line comes before play() has it
    if (talk.mount) {
      const movement = player.getMovementQueue();
      if (movement.isMovementBlocked() || movement.getBlockMovementGeneration() !== talk.hold) return true;
    }
    const current = sender.getSubInterfaceAt(CHATBOX_TARGET);
    if (talk.mount && current && current !== talk.mount) return true;
    return talk.ended || !talk.here() || windowUp(player)
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner);
  }

  /** Ends the talk and closes its own box, never another's. */
  function end(player, talk) {
    if (!talk || talk.ended) return;
    talk.ended = true;
    if (active.get(player) === talk) active.delete(player);
    // A paper has just one box. A remount of even the same group belongs to someone else.
    const sender = player.getPacketSender();
    if (talk.mount && sender.getSubInterfaceAt(CHATBOX_TARGET) !== talk.mount) {
      sender.closeChatboxFor(talk.owner, talk.mount);
    }
    drop(player, talk.owner, talk.cancel);
  }

  /** A look at the talk on every tick, for what sends no event. */
  function watch(player, talk) {
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const open = manager.getOwner() === talk.owner || sender.getChatboxOwner() === talk.owner;
        if (!talk.ended && open && !over(player, talk)) return;
        end(player, talk);
        this.stop();
      }
    })());
  }

  /** Plays a variant of the quest's page with an owner; false when there is none. */
  function play(player, npcId, variant, { npc = null, select, singleBox = false } = {}) {
    end(player, active.get(player));
    const talk = { here: here(player), ended: false };
    const request = { player, npcId, npc, variant: { page, variant }, select, exact: true, handled: false };
    active.set(player, talk);
    api.emitCustomEvent("npc-dialogue:start", request);
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    talk.cancel = request.cancel;
    talk.owner = manager.getOwner?.() ?? sender.getChatboxOwner?.();
    if (!request.handled || !talk.cancel || !talk.owner) {
      if (active.get(player) === talk) active.delete(player);
      return request.handled;
    }
    if (singleBox) {
      talk.hold = player.getMovementQueue().getBlockMovementGeneration();
      talk.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    }
    watch(player, talk);
    return true;
  }

  /** The talk of `event`, for the quest's page alone. */
  const talkOf = (event) => (event.playing?.page === page ? active.get(event.player) : undefined);

  /** After every other listener of a line or an action: what comes with it and after it waits for the check. */
  function hold(event) {
    const { player } = event, talk = talkOf(event);
    if (!talk || event.end || event.skip) return;
    const checked = (run) => () => (over(player, talk) ? end(player, talk) : run?.());
    if (event.kind !== "message") event.before = checked(event.before);
    event.after = checked(event.after);
  }

  /** Before the other listeners of a menu, an option or an action: true, and the event dealt with, when the talk is over. */
  function endsAt(event) {
    const talk = talkOf(event);
    if (!talk?.owner || !over(event.player, talk)) return false;
    finish(event);
    return true;
  }

  /** Ends the talk of `event` at one of its steps. An action's `end` would close whatever window is open, so it gets a step more
   *  of a talk that is over, which does nothing. */
  function finish(event) {
    event.handled = true;
    if ("step" in event && !("options" in event)) event.steps = [{ type: "end" }];
    else event.end = true;
    end(event.player, active.get(event.player));
  }

  /** Runs `next` in `ticks` if the talk of `event` still goes on then. */
  function later({ player }, ticks, next) {
    const talk = active.get(player);
    TaskManager.submit(new CountdownTask({}, ticks, () => {
      if (!talk || (active.get(player) === talk && !over(player, talk))) next();
    }));
  }

  function windowOpened({ player }) {
    const talk = active.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  /** "player:input", before anything answers it: a Continue of a talk that is over goes to nothing. */
  function answered(input) {
    const { player, packet } = input, talk = active.get(player), hidden = covered.get(player);
    if (!talk?.owner && !hidden) return;
    if (talk?.mount && (packet?.type === "dialogue_continue" || packet?.type === "widget_action")
      && packet.widgetId === PAPER_CONTINUE
      && input.clickedMount !== undefined && input.clickedMount !== talk.mount) {
      input.handled = true;
      return;
    }
    flush(player);
    const sender = player.getPacketSender(), owner = sender.getChatboxOwner();
    const lost = talk?.owner !== undefined && over(player, talk);
    if (packet?.type === "dialogue_continue" && packet.widgetId >>> 16 === sender.getChatboxGroupId()
      && ((lost && owner === talk.owner) || (hidden && owner === hidden.owner))) input.handled = true;
    if (lost) end(player, talk);
  }

  return { play, here, settled, windowUp, drop, hold, endsAt, finish, later, windowOpened, answered };
};
