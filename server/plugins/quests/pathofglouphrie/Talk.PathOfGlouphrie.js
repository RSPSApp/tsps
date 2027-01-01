/**
 * The talks, questions and boxes of The Path of Glouphrie outside its scenes. Each has an owner that its chatboxes carry, and is
 * over when its player is taken out of it (dead, teleporting, moved, in a forced move, gone), when another chatbox comes in its
 * place, or when a window opens over it: a main interface, a make menu, a prompt for an amount or a text. What was still to come
 * then does not: no line, stage, item or reward. Ours: no public recording has a talk cut short.
 *
 * It closes its own chatbox alone. Another feature's box, menu or window stays, and works as its own.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { gone } = require("../../world/ScopedTalks");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX = 162, OPTIONS = 219;
const CHATBOX_TARGET = (CHATBOX << 16) | 568;
const LINES = new Set([231, 217, 229, 193]);
/** A sub-interface of these types takes the player's clicks; an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

const talks = new WeakMap();
const owners = new WeakSet();
// A queued reply keeps its mount alive even after another conversation has taken over. Mount -> { talk, entry }: the talk or
// scene it was shown for, and its line.
const questMounts = new WeakMap();

function rememberMount(talk, mount) {
  talk.mount = mount;
  if (mount && LINES.has(mount.groupId)) questMounts.set(mount, { talk, entry: talk.line ?? talk.entry });
}

/** Whether a window is up over the chatbox. */
function covered(player) {
  const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
  return player.getInterfaceId() > 0 || sender.hasInputPrompt()
    || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
}

// A native line changes the current entry. A transcript menu announces its own open.
// Raw sub-interface replacements never present a dialogue entry, even for the same group.
function mounted(player, talk) {
  const sender = player.getPacketSender(), mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
  if (talk.displaced) return false;
  const current = player.getDialogueManager().getCurrent();
  if (talk.entry !== current || talk.menuPending) {
    talk.entry = current;
    talk.menuPending = false;
    rememberMount(talk, mount);
  }
  return mount === talk.mount && (!mount || mount.groupId === sender.getChatboxGroupId());
}

function over(player, talk) {
  const sender = player.getPacketSender();
  return gone(player) || player.isLeavingWorld?.() || player.getTeleportSerial() !== talk.serial
    || player.getInterfaceOpens() !== talk.interfaceOpens
    // A forced walk can move one tile per tick without a ForceMovement. The tree's own scene also blocks movement.
    || ObstacleRunner.isBusy(player)
    || (sender.getChatboxGroupId() >= 0 && (sender.getChatboxOwner() !== talk.owner || !mounted(player, talk)))
    || covered(player);
}

function end(player, talk) {
  if (talks.get(player) === talk) talks.delete(player);
  const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
  if (sender.getChatboxOwner() === talk.owner && !mounted(player, talk)) {
    // Clear the displaced owner without closing the replacement mount.
    talk.prompts.forget(player);
    sender.closeChatboxFor(talk.owner, talk.mount);
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
  } else if (talk.cancel) {
    talk.cancel();
  } else {
    sender.closeChatboxFor(talk.owner);
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
  }
}

/**
 * A second Continue in one tick carries the first line's mount. It counts on the next line of the same talk or scene if that is
 * the same kind of box, as on live; another talk's line, one that took this one's place, or the same line drawn again takes
 * none. Nor does a button's click: core takes that for an option, and closes the line.
 */
function onNextLine({ player, clickedMount, packet, opId }) {
  const shown = questMounts.get(clickedMount), sender = player.getPacketSender(), live = sender.getSubInterfaceAt(CHATBOX_TARGET);
  if (!shown || (packet ? packet.type !== "dialogue_continue" : opId !== undefined)) return false;
  const { talk, entry } = shown;
  if (live?.groupId !== clickedMount.groupId || sender.getChatboxOwner() !== (talk.owner ?? talk)
    || player.getDialogueManager().getCurrent() === entry) return false;
  return talks.get(player) === talk ? mounted(player, talk) : talk.mount === live;
}

function checkContinue(event, group = event.groupId) {
  const { player } = event, sender = player.getPacketSender(), talk = talks.get(player);
  if ((!LINES.has(group) && group !== OPTIONS) || group !== sender.getChatboxGroupId()) return;
  const nextLine = LINES.has(group) && onNextLine(event);
  if (!nextLine && LINES.has(group) && event.clickedMount !== undefined && questMounts.has(event.clickedMount)
    && event.clickedMount !== sender.getSubInterfaceAt(CHATBOX_TARGET)) {
    event.handled = true;
    return;
  }
  const owner = sender.getChatboxOwner();
  if (owners.has(owner) && owner !== talk?.owner) event.handled = true;
  if (!talk) return;
  if (over(player, talk)) {
    if (owner === talk.owner) event.handled = true;
    end(player, talk);
    return;
  }
  // MultiChatboxPrompt checks the mount for menu picks. A repeated Continue counts on the next line alone.
  if (!nextLine && LINES.has(group) && owner === talk.owner && event.clickedMount !== undefined && event.clickedMount !== talk.mount) {
    event.handled = true;
  }
}

// MultiChatboxPrompt closes interfaces before interface-action listeners get the pick.
function handleInput(input) {
  const { player, packet } = input;
  if (packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") {
    const talk = talks.get(player);
    if (talk && player.getPacketSender().hasInputPrompt()) end(player, talk);
    return;
  }
  if (packet?.type === "dialogue_continue" || packet?.type === "widget_action") {
    const group = packet.type === "widget_action" ? packet.groupId ?? (packet.widgetId >>> 16) : packet.widgetId >>> 16;
    checkContinue(input, group);
    const talk = talks.get(player), sender = player.getPacketSender();
    if (!input.handled && talk && group === sender.getChatboxGroupId()) {
      // Native Continue and menu picks can present the next line before the next tick's watch.
      sender.afterInterfaceRemoval(() => {
        if (talks.get(player) === talk && sender.getChatboxOwner() === talk.owner) mounted(player, talk);
      });
    }
  }
}

// Only raw mounts emit interface:opened. The talk's own chatboxes use sendChatboxInterface.
function windowOpened({ player, targetUid }) {
  const talk = talks.get(player);
  if (!talk?.owner) return;
  if (targetUid === CHATBOX_TARGET) talk.displaced = true;
  if (over(player, talk)) end(player, talk);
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
  if (talk) {
    talk.menuPending = true;
    talk.opens = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  }
}

/** A menu's option is picked without a Continue. The quest's own handlers leave an event with `end` alone. */
function checkPick(event) {
  const { player } = event, talk = ofTalk(event);
  if (!talk || (!over(player, talk) && !(player.getPacketSender().getInterruptibleInterfaceOpens() > talk.opens))) return;
  event.end = true;
  end(player, talk);
}

function createTalks(api) {
  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;
  function begin(player, owner) {
    const talk = { owner, prompts: MultiChatboxPrompt, serial: player.getTeleportSerial(), interfaceOpens: player.getInterfaceOpens() };
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    owners.add(talk.owner);
    talk.entry = player.getDialogueManager().getCurrent();
    rememberMount(talk, player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET));
    talk.menuPending = false;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (talks.get(player) !== talk) return this.stop();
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

  /** Before the quest's own listeners of the same events. */
  function register() {
    api.onCustomEvent("player:input", handleInput);
    api.onInterfaceActionClick(checkContinue);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("npc-dialogue:line", noteStart);
    api.onCustomEvent("npc-dialogue:condition", noteStart);
    api.onCustomEvent("npc-dialogue:action", noteStart);
    api.onCustomEvent("npc-dialogue:menu", noteMenu);
    api.onCustomEvent("npc-dialogue:hook", checkPick);
    api.onCustomEvent("npc-dialogue:choice", checkPick);
  }

  /** Whether nothing is up that a box of the quest's would take the place of. */
  const free = (player) => !player.getDialogueManager().isActive() && player.getPacketSender().getChatboxGroupId() < 0 && !covered(player);

  return { play, showBox, ask, free, register };
}

module.exports = { createTalks, CHATBOX_TARGET, rememberMount, covered };
