/**
 * Every chatbox of Regicide: its talks and its message and item boxes. Each starts with an owner of its own, which its
 * boxes and menus carry, and is over when its player is taken out of it (moved, teleporting, in a forced move or dead),
 * when any other chatbox comes in its place, or when a window opens over it: a main interface, a make menu or a prompt for
 * an amount or a text. What is still open then goes on to nothing. Ours: no public recording has a talk cut short.
 *
 * It ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { taken } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createGuard(api) {
  const { Task, TaskManager, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  /** Player -> { owner, serial, cancel, closed }: whose the boxes are, the teleports so far as it began, and what its end runs. */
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
  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  /** Whether nothing at all is open that a talk, a letter or a scroll would take the place of. */
  const clear = (player) => player.getPacketSender().getChatboxGroupId() < 0 && !player.getDialogueManager().isActive() && !covered(player);

  /** Whether a box may open in the place of `owner`'s: no window is up, and no chatbox but that one. */
  function room(player, owner) {
    const sender = player.getPacketSender();
    return !covered(player) && (sender.getChatboxGroupId() < 0 || sender.getChatboxOwner() === owner);
  }

  /** Whether the player has died, left or been moved since, or a chatbox that is not the talk's or a window is up. */
  function over(player, talk) {
    const sender = player.getPacketSender();
    return (talk.valid && !talk.valid()) || player.isRegistered() === false || taken(player) || player.getForceMovement() != null
      || player.getTeleportSerial() !== talk.serial
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner)
      || covered(player);
  }

  const up = (player, talk) => player.getDialogueManager().getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;

  /** Closes the talk's own chatbox, never another's. */
  function shut(player, talk) {
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (sender.getChatboxOwner() === talk.owner && !mounted(sender)) {
      // A make menu is where the box was: closing the box would close that. A menu of the talk's is dropped by a
      // dialogue that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return;
    }
    if (talk.cancel) return void talk.cancel();
    sender.closeChatboxFor(talk.owner);
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
  }

  /** Ends the talk, once; `then` is what a talk continued to its end goes on to. */
  function end(player, talk, then) {
    if (talks.get(player) === talk) talks.delete(player);
    shut(player, talk);
    const { closed } = talk;
    talk.closed = null;
    if (player.isRegistered() === false) return;
    closed?.(player);
    then?.(player);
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
        if (up(player, talk) && !over(player, talk)) return;
        end(player, talk);
        this.stop();
      }
    })());
  }

  /**
   * Plays `{ page, variant }`; false when there is none. `select` narrows its steps, and `then` runs once the last of them has
   * been continued.
   */
  function play(player, npcId, variant, { select, npc = null, then, valid } = {}) {
    const talk = begin(player);
    talk.valid = valid;
    talk.npc = npc;
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { end(player, talk, then); return []; } };
    const request = {
      player, npc, npcId, variant, exact: true, handled: false,
      select: (steps) => [...(select ? select(steps) : steps), finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      if (talks.get(player) === talk) talks.delete(player);
      return false;
    }
    talk.cancel = request.cancel;
    // A menu that comes first is not a dialogue: its chatbox alone has the owner.
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    if (talk.owner) watch(player, talk);
    return true;
  }

  /** One box of its own, a dialogue at index 0. `closed` runs once, as it is continued or goes any other way. */
  function showBox(player, dialogue, closed) {
    if (taken(player)) return void closed?.(player);
    const talk = begin(player);
    talk.owner = Object.freeze({});
    talk.closed = closed;
    const finish = new ActionDialogue(1, { execute: () => end(player, talk) });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue).add(finish), talk.owner);
    watch(player, talk);
  }

  /** Whether the quest's own message or item box is what is up. */
  const ownBox = (player) => talking(player) && !talks.get(player).cancel && !over(player, talks.get(player));

  /** Whether one of the quest's own talks or boxes is up. */
  function talking(player) {
    const talk = talks.get(player);
    return talk?.owner !== undefined && up(player, talk);
  }

  /** A window opened over the talk ends it at once, and stays open itself. The talk's own boxes send no such event. */
  function windowOpened({ player }) {
    const talk = talks.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  /**
   * "player:input": every Continue and every pick comes through here before anything acts on it. With the talk over, an answer
   * to its own box or menu goes to nothing; one to another's is left to that box, with no talk behind it to go on.
   */
  function answered(input) {
    const { player, packet } = input;
    // A prompt can open and be answered between ticks. End the talk before the prompt's handler clears it.
    if (packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") {
      const talk = talks.get(player);
      if (talk?.owner && player.getPacketSender().hasInputPrompt()) end(player, talk);
      return;
    }
    if (packet?.type !== "dialogue_continue") return;
    const sender = player.getPacketSender();
    if (packet.widgetId >>> 16 !== sender.getChatboxGroupId()) return;
    const owner = sender.getChatboxOwner(), talk = talks.get(player);
    // On its way as a make menu took the box's place: left to go on, it would close the menu.
    if (owners.has(owner) && !mounted(sender)) input.handled = true;
    if (!talk?.owner || !over(player, talk)) return;
    if (owner === talk.owner) input.handled = true;
    end(player, talk);
  }

  api.onCustomEvent("interface:opened", windowOpened);
  api.onCustomEvent("player:input", answered);

  function retire(player, actors) {
    const talk = talks.get(player);
    if (talk?.npc && actors.includes(talk.npc)) end(player, talk);
  }

  return { retire, play, showBox, talking, ownBox, clear, room, close: (player, owner) => shut(player, { owner }) };
};
