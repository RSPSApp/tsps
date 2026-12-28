/**
 * Every chatbox of Witch's House: the Boy's talks, the lines and message boxes at the house, and the item boxes. Each starts
 * with an owner of its own, which its boxes and menus carry, and is over when its player is taken out of it (moved,
 * teleporting, in a forced move or dead), when any other chatbox comes in its place, or when a window opens over it: a main
 * interface, a make menu or a prompt for an amount or a text. What is still open then goes on to nothing: no line, no stage,
 * no ball, no reward. Ours: no public recording has a talk cut short.
 *
 * It ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { taken } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api, { npcId, page }) {
  const { Task, TaskManager, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  /**
   * Player -> { owner, serial, cancel, startedOn, opens }: whose chatboxes are the talk's own, the teleports so far as it
   * began, and the interfaces opened so far as its last menu came up.
   */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  /** Whether a window is up over the chatbox: a main interface, a make menu in the chatbox's place, or a prompt. */
  function covered(player) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
  function mounted(sender) {
    return sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();
  }

  /** Whether the player has died, left or been moved since, or a chatbox that is not the talk's or a window is up. */
  function over(player, talk) {
    const sender = player.getPacketSender();
    return player.isRegistered() === false || taken(player) || player.getForceMovement() != null
      || player.getTeleportSerial() !== talk.serial
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner)
      || covered(player);
  }

  /** Ends the talk and closes its own chatbox, never another's. */
  function end(player, talk) {
    if (talks.get(player) === talk) talks.delete(player);
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (sender.getChatboxOwner() === talk.owner && !mounted(sender)) {
      // A make menu is where the box was: closing the box would close that. A menu of the talk's is dropped by a
      // dialogue that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return true;
    }
    if (talk.cancel) return talk.cancel();
    sender.closeChatboxFor(talk.owner);
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
    return true;
  }

  function begin(player) {
    const talk = { serial: player.getTeleportSerial() };
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    if (talk.owner) owners.add(talk.owner);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const open = player.getDialogueManager().getOwner() === talk.owner
          || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (open && !over(player, talk)) return;
        end(player, talk);
        this.stop();
      }
    })());
  }

  /** Plays a variant of the quest's page, or `{ page, variant }`; false when there is none. */
  function play(player, variant, npc = null) {
    const talk = begin(player);
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { end(player, talk); return []; } };
    const request = {
      player, npc, npcId, exact: true, handled: false,
      variant: typeof variant === "string" ? { page, variant } : variant,
      select: (steps) => [...steps, finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      talks.delete(player);
      return false;
    }
    talk.cancel = request.cancel;
    talk.owner = player.getDialogueManager().getOwner();
    watch(player, talk);
    return true;
  }

  /** One box of its own (an ItemStatementDialogue, say, at index 0). */
  function showBox(player, dialogue) {
    const talk = begin(player);
    talk.owner = Object.freeze({});
    const finish = new ActionDialogue(1, { execute: () => end(player, talk) });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue).add(finish), talk.owner);
    watch(player, talk);
  }

  /**
   * Every Continue comes through here before the dialogue under it hears of it. With the talk over, a Continue of its own
   * box closes that; one of another's box is left to that box, with no talk behind it to go on.
   */
  function checkContinue(event) {
    const { player } = event, sender = player.getPacketSender();
    const talk = talks.get(player);
    // A Continue on its way as a make menu took the box's place: left to go on, it would close the menu.
    if (event.groupId === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      event.handled = true;
      return;
    }
    if (!talk || event.groupId !== sender.getChatboxGroupId() || !over(player, talk)) return;
    const own = sender.getChatboxOwner() === talk.owner;
    end(player, talk);
    if (own) event.handled = true;
  }

  /** A talk's first line comes as it starts: its `startedOn` names the talk in the events of its menus. */
  function noteStart(event) {
    const talk = talks.get(event.player);
    if (talk && !talk.owner) talk.startedOn = event.startedOn;
  }

  /** A window opened over the talk ends it at once, and stays open itself. The talk's own boxes send no such event. */
  function windowOpened({ player }) {
    const talk = talks.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  /** The menu about to come up is one more interface opened. */
  function noteMenu(event) {
    const talk = talks.get(event.player);
    if (talk?.startedOn && talk.startedOn === event.startedOn) talk.opens = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  }

  /**
   * A menu's option is picked without a Continue. Before the quest's own handlers, which leave an event with `end` alone.
   * Main's menu closes every interface first, so a prompt opened over it since shows in the count alone.
   */
  function checkPick(event) {
    const { player } = event, talk = talks.get(player);
    if (!talk?.startedOn || talk.startedOn !== event.startedOn) return;
    if (!over(player, talk) && !(player.getPacketSender().getInterruptibleInterfaceOpens() > talk.opens)) return;
    event.end = true;
    end(player, talk);
  }

  function register() {
    api.onInterfaceActionClick(checkContinue);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("npc-dialogue:line", noteStart);
    api.onCustomEvent("npc-dialogue:menu", noteMenu);
    api.onCustomEvent("npc-dialogue:hook", checkPick);
    api.onCustomEvent("npc-dialogue:choice", checkPick);
  }

  return { play, showBox, register };
};
