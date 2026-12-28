"use strict";

/**
 * Every chatbox of Shadow of the Storm: the talks, the lone lines and boxes, and the word menus of a chant. Each is played with an
 * owner of its own and is over when its player is taken out of it (moved, teleporting, in a forced move or dead), when another
 * chatbox comes in its place, or when a window opens over it: a main interface, a make menu or a prompt. What was still open then
 * goes on to nothing: no line, no stage, no item. Ours: no public recording has a talk of this quest cut short.
 *
 * It ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { taken } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks; an overlay (the storm, a fade) is another type. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api) {
  const { Task, TaskManager, DialogueChainBuilder, ActionDialogue, StatementDialogue, MultiChatboxPrompt } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  /**
   * Player -> their talk: { owner, serial, cancel, startedOn, opens }. `serial` counts the teleports before it began, `opens` the
   * interfaces opened up to its last menu.
   */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  /** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  /** Whether a window is up over the chatbox. */
  function covered(player) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** Whether nothing is on their screen that a box of ours would close or lie under: no chat, menu, make menu, window or prompt. */
  function clear(player) {
    return !player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET) && player.getDialogueManager().isActive() !== true
      && !MultiChatboxPrompt.getPending(player) && !covered(player);
  }

  function over(player, talk) {
    const sender = player.getPacketSender();
    return player.isRegistered() === false || taken(player) || player.getForceMovement() != null
      || player.getTeleportSerial() !== talk.serial
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner)
      || covered(player);
  }

  /** Ends the talk and closes its own chatbox, never another's. */
  function close(player, talk) {
    if (talks.get(player) === talk) talks.delete(player);
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (talk.owner && sender.getChatboxOwner() === talk.owner && !mounted(sender)) {
      // A make menu is where the box was, and closing the box would close that. The chain under it is dropped alone.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return;
    }
    if (talk.cancel) { talk.cancel(); return; }
    if (!talk.owner) return;
    sender.closeChatboxFor(talk.owner);
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
  }

  function begin(player) {
    const talk = { serial: player.getTeleportSerial() };
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    owners.add(talk.owner);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const open = player.getDialogueManager().getOwner() === talk.owner
          || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (open && !over(player, talk)) return;
        close(player, talk);
        this.stop();
      }
    })());
  }

  /** Plays a variant of a page, its steps narrowed by `select`; false when there is none. */
  function play(player, npcId, page, variant, select, npc = null) {
    const talk = begin(player);
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { close(player, talk); return []; } };
    const narrowed = (steps) => {
      const kept = select ? select(steps) : steps;
      return kept?.length ? [...kept, finish] : [];
    };
    const request = { player, npc, npcId, variant: { page, variant }, exact: true, handled: false, select: narrowed };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      talks.delete(player);
      // Without NpcDialogues (a test of the quest alone) there is nobody to hand the talk to.
      return startTranscript(api, player, npcId, page, variant, select, npc);
    }
    talk.cancel = request.cancel;
    if (talks.get(player) !== talk) return true; // its first step began another
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    if (talk.owner) watch(player, talk);
    return true;
  }

  /** Entries of its own (boxes, lines), numbered from 0; `then` runs once the last is continued. */
  function show(player, entries, then = null) {
    const talk = begin(player);
    talk.owner = Object.freeze({});
    const chain = new DialogueChainBuilder();
    for (const entry of entries) chain.add(entry);
    chain.add(new ActionDialogue(entries.length, { execute: () => { close(player, talk); then?.(); } }));
    player.getDialogueManager().startDialogues(chain, talk.owner);
    watch(player, talk);
    return talk;
  }

  /** A message with no continue: it stands until something takes its place, or until it is over as any talk. */
  function hold(player, text) {
    const talk = begin(player), sender = player.getPacketSender();
    talk.owner = Object.freeze({});
    const execute = () => sender.withChatboxOwner(talk.owner, () => StatementDialogue.send(player, text, false));
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute }, true)), talk.owner);
    watch(player, talk);
    return talk;
  }

  /** The quest itself has just moved the player, with this talk still on their screen. */
  function carry(player, talk) {
    if (talks.get(player) === talk) talk.serial = player.getTeleportSerial();
  }

  /** The talk they are in, or null. */
  const current = (player) => (talks.get(player)?.owner ? talks.get(player) : null);

  /** A menu of its own: `options` are [words, what it does]. */
  function ask(player, title, options) {
    const talk = begin(player), sender = player.getPacketSender();
    talk.owner = Object.freeze({});
    const pairs = options.flatMap(([words, pick]) => [words, () => {
      // Main closes every interface as a menu is answered, so a prompt opened over it since shows in the count alone.
      if (over(player, talk) || sender.getInterruptibleInterfaceOpens() > talk.opens) { close(player, talk); return; }
      close(player, talk);
      pick();
    }]);
    talk.opens = sender.getInterruptibleInterfaceOpens() + 1;
    sender.withChatboxOwner(talk.owner, () => api.sendMultiChatboxPrompt(player, title, ...pairs));
    watch(player, talk);
  }

  /**
   * Every Continue comes through here before the dialogue under it hears of it. With the talk over, a Continue of its own box
   * closes that; one of another's box is left to that box, with no talk behind it to go on.
   */
  function checkContinue(event) {
    const { player } = event, sender = player.getPacketSender();
    // A Continue on its way as a make menu took the box's place: left to go on, it would close the menu.
    if (event.groupId === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      event.handled = true;
      return;
    }
    const talk = talks.get(player);
    if (!talk?.owner || event.groupId !== sender.getChatboxGroupId() || !over(player, talk)) return;
    const own = sender.getChatboxOwner() === talk.owner;
    close(player, talk);
    if (own) event.handled = true;
  }

  /** A talk's first line comes as it starts: its `startedOn` names the talk in the events of its menus. */
  function noteStart(event) {
    const talk = talks.get(event.player);
    if (talk && !talk.owner) talk.startedOn = event.startedOn;
  }

  function noteMenu(event) {
    const talk = talks.get(event.player);
    if (!talk) return;
    if (!talk.owner) talk.startedOn = event.startedOn; // a talk that opens with its menu
    if (talk.startedOn === event.startedOn) talk.opens = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  }

  /** A transcript menu's option is picked without a Continue. Before the quest's own handlers, which leave an `end` event alone. */
  function checkPick(event) {
    const { player } = event, talk = talks.get(player);
    if (!talk?.owner || !talk.startedOn || talk.startedOn !== event.startedOn) return;
    if (!over(player, talk) && !(player.getPacketSender().getInterruptibleInterfaceOpens() > talk.opens)) return;
    event.end = true;
    close(player, talk);
  }

  /** A window opened over the talk ends it at once, and stays open itself. The talk's own boxes send no such event. */
  function windowOpened({ player }) {
    const talk = player && talks.get(player);
    if (talk?.owner && over(player, talk)) close(player, talk);
  }

  /** Whether this is still the player's talk, with them in it. */
  const going = (player, talk) => talks.get(player) === talk && !over(player, talk);

  /** Before the quest's own dialogue listeners. */
  function register() {
    api.onInterfaceActionClick(checkContinue);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("npc-dialogue:line", noteStart);
    api.onCustomEvent("npc-dialogue:menu", noteMenu);
    api.onCustomEvent("npc-dialogue:hook", checkPick);
    api.onCustomEvent("npc-dialogue:choice", checkPick);
  }

  return { play, show, ask, hold, carry, current, clear, close, going, register };
};
