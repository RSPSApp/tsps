/**
 * Throne of Miscellania's talks before the quest is complete. Each is played through "npc-dialogue:start", so its boxes and menus
 * carry an owner and it can be cancelled. It ends, and nothing more of it is said, given or moved on, once
 * - the player is taken out of it: dead, teleporting, logged out, in a forced move or moved elsewhere;
 * - another chatbox, a make menu, or an amount or text prompt takes its place, or a main interface (a bank) opens over it.
 * What took its place stays as it is. A walk or another click closes the chat by itself.
 * Ours: no public recording continues a talk after any of these.
 */
const { gone } = require("../../world/ScopedTalks");

/** Where every chatbox is mounted, a make menu too. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** The interface types that hold the main screen: a modal, and one the client also closes by itself. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api) {
  const { Task, TaskManager, ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core;
  /** The tile a talk started on, one object for all its events -> the talk. */
  const talks = new WeakMap();
  /** Player -> their latest talk: { player, serial, owner, cancel, over, left, closing, mount, opens, covered }. */
  const latest = new WeakMap();
  /** The talk whose first events are being answered: they come before "npc-dialogue:start" returns. */
  let starting = null;

  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  /** Whether a main interface or a prompt is up. */
  function windowUp(player) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** Whether something else is up in the talk's place, or has been since its own box came. */
  function displaced(talk) {
    const { player, owner } = talk, sender = player.getPacketSender();
    // Prompt scripts count as opens before a feature installs its answer; each new mount is one open of the talk's own.
    const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    if (mount && mount !== talk.mount && sender.getChatboxOwner() === owner) {
      talk.mount = mount;
      talk.opens++;
    }
    return windowUp(player) || sender.getInterruptibleInterfaceOpens() > talk.opens
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner);
  }

  const lost = (talk) => gone(talk.player) || talk.serial !== talk.player.getTeleportSerial() || displaced(talk);

  /** Closes the talk's own box, and nothing that has come in its place. */
  function close(talk) {
    const { player, owner } = talk, sender = player.getPacketSender(), manager = player.getDialogueManager();
    talk.over = true;
    if (sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHATBOX_TARGET) && !mounted(sender)) {
      talk.covered = true;
      // A make menu has taken the mount: drop the old dialogue and its pending choice without unmounting the menu.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
    } else if (talk.cancel) talk.cancel();
    else {
      sender.closeChatboxFor(owner);
      if (manager.getOwner() === owner) manager.reset();
    }
  }

  /** Ends a talk its player was taken out of. */
  function leave(talk) {
    talk.left = true;
    close(talk);
    talk.closing?.undone();
  }

  /** The talk's last box has been continued. */
  function finish(talk) {
    if (talk.over) return;
    if (lost(talk)) leave(talk);
    else {
      close(talk);
      talk.closing?.done();
    }
  }

  /** A pick in the make menu unmounts it without a close event: the old owner goes once the pick could have opened a box of its own. */
  function releaseCovered(talk) {
    const { player, owner } = talk, sender = player.getPacketSender();
    if (sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHATBOX_TARGET) && player.isRegistered() !== false) return;
    talk.covered = false;
    if (talk.cancel) talk.cancel();
    else sender.closeChatboxFor(owner);
  }

  function leaveIfLost(player) {
    const talk = latest.get(player);
    if (talk && !talk.over && lost(talk)) leave(talk);
  }

  /** A look at the talk on every tick until its last box is gone. */
  function watch(talk) {
    const { player } = talk, manager = player.getDialogueManager(), sender = player.getPacketSender();
    talk.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    talk.opens = sender.getInterruptibleInterfaceOpens();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (!talk.over && lost(talk)) leave(talk);
        if (talk.covered) {
          releaseCovered(talk);
          if (talk.covered) return;
        }
        const on = manager.getOwner() === talk.owner || sender.getChatboxOwner() === talk.owner;
        if (!talk.over && on) return;
        if (!talk.over) leave(talk); // closed by a walk or another click
        this.stop();
      }
    })());
  }

  /** Every line names the tile its talk started on. */
  function noteTalk({ startedOn }) {
    if (starting && startedOn) talks.set(startedOn, starting);
  }

  /** The transcript's own "end" is a last box continued too. */
  function finishAtEnd({ startedOn, step }) {
    const talk = talks.get(startedOn);
    if (talk && step?.type === "end") finish(talk);
  }

  /**
   * A menu of one option gets "Goodbye." from the transcript player, which closes whatever is up: the talk has one of its own,
   * which ends the talk alone (Prince Brand asked whether the ring is for him).
   */
  function addGoodbye(menu) {
    if (talks.has(menu.startedOn) && menu.options.length === 1) menu.options = [...menu.options, { text: "Goodbye.", steps: [{ type: "end" }] }];
  }

  /** A menu's pick reaches its talk before `leaveBeforeContinue` can: the talk ends here, and the pick does nothing. */
  function refusePick(event) {
    const talk = talks.get(event.startedOn);
    if (!talk || (!talk.over && !lost(talk))) return;
    if (!talk.over) leave(talk);
    event.handled = true;
    event.end = true;
  }

  /** Runs before a Continue is answered: one on a box that took the talk's place is that box's own. */
  function leaveBeforeContinue({ player }) {
    leaveIfLost(player);
  }

  function leaveUnderWindow({ player, type }) {
    const talk = latest.get(player);
    if (talk && !talk.over && MODAL_TYPES.has(type) && displaced(talk)) leave(talk);
  }

  /** A menu's answer otherwise closes every interface before the choice event. */
  function beforeReply(input) {
    const { player, packet } = input, talk = latest.get(player);
    if (!talk) return;
    const sender = player.getPacketSender();
    if (talk.covered) {
      releaseCovered(talk);
      if (talk.covered && packet.type === "dialogue_continue") {
        sender.afterInterfaceRemoval(() => { if (talk.covered) releaseCovered(talk); });
      }
    }
    if (packet.type !== "dialogue_continue" || !talk.owner) return;
    if (sender.getChatboxOwner() !== talk.owner || packet.widgetId >>> 16 !== sender.getChatboxGroupId()) return;
    if (!talk.over && !lost(talk)) return;
    input.handled = true;
    if (!talk.over) leave(talk);
  }

  /** Plays a variant of a page. Whether it plays. */
  function play(player, npcId, page, variant, { npc = null, select } = {}) {
    if (gone(player)) return false;
    const before = latest.get(player);
    if (before && !before.over) leave(before);
    const talk = { player, serial: player.getTeleportSerial(), owner: undefined, cancel: undefined, over: false, left: false };
    const last = { type: "play", play: () => { finish(talk); return []; } };
    const request = {
      player, npc, npcId, variant: { page, variant }, exact: true, handled: false,
      select: (steps) => [...(select ? select(steps) : steps), last],
    };
    starting = talk;
    try {
      api.emitCustomEvent("npc-dialogue:start", request);
    } finally {
      starting = null;
    }
    if (!request.handled) return false;
    talk.cancel = request.cancel;
    // A talk that opens with a menu has only the menu's owner so far.
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    latest.set(player, talk);
    watch(talk);
    return true;
  }

  /** The player's talk, if one is on. */
  function current(player) {
    const talk = latest.get(player);
    return talk && !talk.over ? talk : undefined;
  }

  return {
    play,
    /** The player's talk is said to its end, and closes its own box alone. False for a player who has been taken out of it. */
    finish(player) {
      const talk = current(player);
      if (talk) finish(talk);
      return !talk?.left;
    },
    /** Breaks the player's talk off where it is, and closes its own box alone. */
    end(player) {
      const talk = current(player);
      if (talk) leave(talk);
    },
    /** Plays the talk that goes on from the player's own, with the same click, unless something else opened as that one closed. */
    follow(player, ...what) {
      const talk = current(player);
      if (talk) {
        finish(talk);
        if (talk.left || windowUp(player) || player.getPacketSender().getChatboxGroupId() >= 0) return false;
      }
      return play(player, ...what);
    },
    /** What the player's talk brings as its last box is continued (`done`), or once it is left before that (`undone`). */
    atClose(player, done, undone) {
      const talk = latest.get(player);
      if (talk && !talk.over) talk.closing = { done, undone };
    },
    /** Registered once, before the quest's own listeners, which leave an event with `end` alone. */
    register() {
      for (const name of ["line", "menu", "action"]) api.onCustomEvent(`npc-dialogue:${name}`, noteTalk);
      api.onCustomEvent("npc-dialogue:action", finishAtEnd);
      api.onCustomEvent("npc-dialogue:menu", addGoodbye);
      api.onCustomEvent("npc-dialogue:hook", refusePick);
      api.onCustomEvent("npc-dialogue:choice", refusePick);
      api.onCustomEvent("interface:opened", leaveUnderWindow);
      api.onCustomEvent("player:input", beforeReply);
      api.onInterfaceActionClick(leaveBeforeContinue);
    },
  };
};
