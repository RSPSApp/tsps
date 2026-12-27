/**
 * The talks, questions and boxes of The Path of Glouphrie outside its scenes. Each has an owner that its chatboxes carry, and is
 * over when its player is taken out of it (dead, teleporting, moved, in a forced move, gone), when another chatbox comes in its
 * place, or when a window opens over it: a main interface, a make menu, a prompt for an amount or a text. What was still to come
 * then does not: no line, stage, item or reward. Ours: no public recording has a talk cut short.
 *
 * It closes its own chatbox alone. Another feature's box, menu or window stays, and works as its own.
 */
const { taken } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks; an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

/** Dead, teleporting, out of the world, or in a forced move that has yet to land. */
const gone = (player) => player.isRegistered() === false || taken(player) || player.getForceMovement() != null;

function createTalks(api) {
  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;
  /** Player -> { owner, serial, cancel, startedOn, opens }: `opens` counts the interfaces opened as the talk's last menu came up. */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  /** Whether a window is up over the chatbox. */
  function covered(player) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** Whether the chatbox last opened is still there: a make menu takes its place without a word to it. */
  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  function over(player, talk) {
    const sender = player.getPacketSender();
    return gone(player) || player.getTeleportSerial() !== talk.serial
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner) || covered(player);
  }

  function end(player, talk) {
    if (talks.get(player) === talk) talks.delete(player);
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (sender.getChatboxOwner() === talk.owner && !mounted(sender)) {
      // Closing the box would close the make menu in its place: the talk is dropped by a dialogue that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
    } else if (talk.cancel) {
      talk.cancel();
    } else {
      sender.closeChatboxFor(talk.owner);
      if (dialogues.getOwner() === talk.owner) dialogues.reset();
    }
  }

  function begin(player, owner) {
    const talk = { owner, serial: player.getTeleportSerial() };
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    owners.add(talk.owner);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const open = player.getDialogueManager().getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (open && !over(player, talk)) return;
        end(player, talk);
        this.stop();
      }
    })());
  }

  /**
   * Play the selected talk, optionally starting after the final scene's arrival step.
   */
  function play(player, npcId, { npc = null, variant, after } = {}) {
    const talk = begin(player);
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { end(player, talk); return []; } };
    const start = (steps) => after ? steps.findIndex((step) => step.id === after) + 1 : 0;
    const request = {
      player, npc, npcId, variant, exact: variant !== undefined, handled: false,
      select: (steps) => [...steps.slice(start(steps)), finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      if (talks.get(player) === talk) talks.delete(player);
      return false;
    }
    talk.cancel = request.cancel;
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    if (talk.owner) watch(player, talk);
    return true;
  }

  /** A box of the quest's own (a dialogue at index 0); `then` follows its Continue. */
  function showBox(player, dialogue, then) {
    const talk = begin(player, Object.freeze({}));
    const finish = new ActionDialogue(1, { execute() { end(player, talk); then?.(); } });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue).add(finish), talk.owner);
    watch(player, talk);
  }

  /** A "Yes." or "No." question of the quest's own. */
  function ask(player, question, yes) {
    const talk = begin(player, Object.freeze({})), sender = player.getPacketSender();
    const answered = (then) => () => {
      // Main's menu closes every interface before it answers, so a prompt opened over it since shows in the count alone.
      const lost = talks.get(player) !== talk || over(player, talk) || sender.getInterruptibleInterfaceOpens() > talk.opens;
      end(player, talk);
      if (!lost) then?.();
    };
    sender.withChatboxOwner(talk.owner, () => api.sendMultiChatboxPrompt(player, question, "Yes.", answered(yes), "No.", answered()));
    talk.opens = sender.getInterruptibleInterfaceOpens();
    watch(player, talk);
  }

  /**
   * Every Continue and pick comes through here before what it answers. With the talk over, one on its own box closes that; one on
   * another's is left to it, with no talk behind it to go on.
   */
  function checkContinue(event) {
    const { player } = event, sender = player.getPacketSender(), talk = talks.get(player);
    if (event.groupId !== sender.getChatboxGroupId()) return;
    // On its way as a make menu took the box's place: left to go on, it would close the menu.
    if (owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      event.handled = true;
      return;
    }
    if (!talk || !over(player, talk)) return;
    const own = sender.getChatboxOwner() === talk.owner;
    end(player, talk);
    if (own) event.handled = true;
  }

  /** A window opened over the talk ends it at once, and stays open itself. */
  function windowOpened({ player }) {
    const talk = talks.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  /** The first event comes as the talk starts: its `startedOn` names the talk in all the others. */
  function noteStart({ player, startedOn }) {
    const talk = talks.get(player);
    if (talk && !talk.owner) talk.startedOn ??= startedOn;
  }

  const ofTalk = ({ player, startedOn }) => {
    const talk = talks.get(player);
    return talk?.startedOn && talk.startedOn === startedOn ? talk : null;
  };

  /** The menu about to come up is one more interface opened. */
  function noteMenu(event) {
    noteStart(event);
    const talk = ofTalk(event);
    if (talk) talk.opens = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  }

  /** A menu's option is picked without a Continue. The quest's own handlers leave an event with `end` alone. */
  function checkPick(event) {
    const { player } = event, talk = ofTalk(event);
    if (!talk || (!over(player, talk) && !(player.getPacketSender().getInterruptibleInterfaceOpens() > talk.opens))) return;
    event.end = true;
    end(player, talk);
  }

  /** Before the quest's own listeners of the same events. */
  function register() {
    // An input prompt may be answered between watcher ticks. Leave its reply to the prompt handler.
    api.onCustomEvent("player:input", ({ player, packet }) => {
      if (packet?.type !== "dialogue_amount" && packet?.type !== "dialogue_input") return;
      const talk = talks.get(player);
      if (talk && player.getPacketSender().hasInputPrompt()) end(player, talk);
    });
    api.onInterfaceActionClick(checkContinue);
    api.onCustomEvent("interface:opened", windowOpened);
    for (const name of ["line", "condition", "action"]) api.onCustomEvent(`npc-dialogue:${name}`, noteStart);
    api.onCustomEvent("npc-dialogue:menu", noteMenu);
    api.onCustomEvent("npc-dialogue:hook", checkPick);
    api.onCustomEvent("npc-dialogue:choice", checkPick);
  }

  /** Whether nothing is up that a box of the quest's would take the place of. */
  const free = (player) => !player.getDialogueManager().isActive() && player.getPacketSender().getChatboxGroupId() < 0 && !covered(player);

  return { play, showBox, ask, free, register };
}

module.exports = { createTalks, gone };
