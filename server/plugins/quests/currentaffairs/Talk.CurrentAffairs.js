/**
 * Current Affairs' talks. Each is played through "npc-dialogue:start", so its boxes and menus carry an owner and the talk
 * can be cancelled. It ends, and nothing more of it is said, given or moved on, once
 * - the player is taken out of it: dead, teleporting, in a forced move or moved elsewhere;
 * - another chatbox, of whatever kind, a creation menu, or an amount or text prompt takes its place, or a main interface (a
 *   bank) opens over it.
 * What took its place stays as it is. A walk or another click closes the chat by itself.
 * Ours: no public recording continues a talk after any of these.
 */
const { gone } = require("../../world/ScopedTalks");

const CHATBOX_TARGET = (162 << 16) | 568;
/** The interface types that hold the main screen: a modal, and one the client also closes by itself. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api) {
  const { Task, TaskManager, ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core;
  /** The tile a talk started on, one object for all its events -> the talk. */
  const talks = new WeakMap();
  /** Player -> their latest talk: { player, serial, owner, cancel, over }. */
  const latest = new WeakMap();
  /** The talk whose first events are being answered: they come before "npc-dialogue:start" returns. */
  let starting = null;

  /** Whether another chatbox, or an amount or text prompt, is up in the talk's place. */
  function displaced(talk) {
    const { player, owner } = talk;
    const sender = player.getPacketSender();
    const group = sender.getChatboxGroupId();
    // Prompt scripts count as opens even before a feature installs its answer action.
    // Each new chatbox mount accounts for one open of the talk's own.
    const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    if (mount && mount !== talk.mount && sender.getChatboxOwner() === owner) {
      talk.mount = mount;
      talk.opens++;
    }
    return player.getInterfaceId() > 0 || sender.hasInputPrompt() || sender.getInterruptibleInterfaceOpens() > talk.opens
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== group && MODAL_TYPES.has(type))
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner);
  }

  const lost = (talk) => gone(talk.player) || talk.serial !== talk.player.getTeleportSerial() || displaced(talk);

  /** Ends the talk and closes its own box, and nothing that has come in its place. */
  function end(talk) {
    talk.over = true;
    const { player, owner } = talk, sender = player.getPacketSender(), manager = player.getDialogueManager();
    if (sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHATBOX_TARGET) && !mounted(sender)) {
      talk.covered = true;
      // A make menu has taken the mount. Drop the old dialogue and pending choice without unmounting it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
    } else if (talk.cancel) talk.cancel();
    else {
      sender.closeChatboxFor(owner);
      if (manager.getOwner() === owner) manager.reset();
    }
  }

  // A creation pick unmounts the menu without a close event. Release only the old owner,
  // after the pick has had a chance to install a new box of its own.
  function releaseCovered(talk) {
    const { player, owner } = talk, sender = player.getPacketSender();
    if (sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHATBOX_TARGET)
      && player.isRegistered() !== false) return;
    talk.covered = false;
    if (talk.cancel) talk.cancel();
    else sender.closeChatboxFor(owner);
  }

  /** The player's talk, ended if it has lost them. */
  function endIfLost(player) {
    const talk = latest.get(player);
    if (talk && !talk.over && lost(talk)) end(talk);
  }

  /** A look at the talk on every tick until its last box is gone. */
  function watch(talk) {
    const { player } = talk, manager = player.getDialogueManager();
    const sender = player.getPacketSender();
    talk.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    talk.opens = sender.getInterruptibleInterfaceOpens();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (!talk.over && lost(talk)) end(talk);
        if (talk.covered) {
          releaseCovered(talk);
          if (talk.covered) return;
        }
        const on = manager.getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (!talk.over && on) return;
        talk.over = true;
        this.stop();
      }
    })());
  }

  /** A menu's pick reaches its talk before `endBeforeContinue` can: the talk ends here, and the pick does nothing. */
  function refusePick(event) {
    const talk = talks.get(event.startedOn);
    if (!talk || (!talk.over && !lost(talk))) return;
    end(talk);
    event.handled = true;
    event.end = true;
  }

  /** Every line names the tile its talk started on. */
  function noteTalk({ startedOn }) {
    if (starting && startedOn) talks.set(startedOn, starting);
  }

  /** Runs before a Continue is answered: one on a box that took the talk's place is that box's own. */
  function endBeforeContinue({ player }) {
    endIfLost(player);
  }

  function mounted(sender) {
    return sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();
  }

  function endUnderWindow({ player, type }) {
    const talk = latest.get(player);
    if (talk && !talk.over && MODAL_TYPES.has(type) && displaced(talk)) end(talk);
  }

  // A menu answer otherwise closes every interface before the choice event.
  function beforeReply(input) {
    const { player, packet } = input;
    const talk = latest.get(player);
    if (!talk) return;
    const sender = player.getPacketSender();
    if (talk.covered) {
      releaseCovered(talk);
      if (talk.covered && packet.type === "dialogue_continue") {
        sender.afterInterfaceRemoval(() => { if (talk.covered) releaseCovered(talk); });
      }
    }
    if (packet.type !== "dialogue_continue") return;
    if (!talk?.owner || sender.getChatboxOwner() !== talk.owner || packet.widgetId >>> 16 !== sender.getChatboxGroupId()) return;
    if (!talk.over && !lost(talk)) return;
    input.handled = true;
    if (!talk.over) end(talk);
  }

  return {
    /** Registered once, before the quest's own listeners, which leave an event with `end` alone. */
    register() {
      for (const name of ["line", "menu", "action"]) api.onCustomEvent(`npc-dialogue:${name}`, noteTalk);
      api.onCustomEvent("npc-dialogue:hook", refusePick);
      api.onCustomEvent("npc-dialogue:choice", refusePick);
      api.onCustomEvent("interface:opened", endUnderWindow);
      api.onCustomEvent("player:input", beforeReply);
      api.onInterfaceActionClick(endBeforeContinue);
    },
    showBox(player, dialogue) {
      const talk = { player, serial: player.getTeleportSerial(), owner: Object.freeze({}) };
      latest.set(player, talk);
      const finish = new ActionDialogue(1, { execute: () => end(talk) });
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue).add(finish), talk.owner);
      watch(talk);
    },
    /** Plays a variant of a page; `select` can change its steps. Whether it plays. */
    play(player, npcId, page, variant, { npc = null, select } = {}) {
      if (gone(player)) return false;
      const talk = { player, serial: player.getTeleportSerial(), owner: undefined, cancel: undefined, over: false };
      const finish = { type: "play", play: () => { end(talk); return []; } };
      const request = {
        player, npc, npcId, variant: { page, variant }, exact: true, handled: false,
        select: (steps) => [...(select ? select(steps) : steps), finish],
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
    },
  };
};
