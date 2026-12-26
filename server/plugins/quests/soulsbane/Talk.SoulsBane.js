/**
 * The quest's talks, on the surface and in the rift, and its own questions. Each has an owner, which its lines and menus
 * carry, and is looked at on every tick and every continue. A teleport, a death, a forced move or any other move that takes the
 * player out of it ends it: the line or menu still on screen goes on to nothing. So does another box, a main interface or
 * an input prompt that comes over it, which stays and is its own opener's to close. A walk closes the chat by itself. The
 * talks after the quest are on Tolna's own page. Ours: no public recording continues such a line.
 */
const { gone } = require("../../world/ScopedTalks");
const { HEAD, PAGE } = require("./Common.SoulsBane");

const AFTER_PAGE = "Tolna";
/** Where every chatbox is mounted, a make menu (group 270) too. */
const CHATBOX_SLOT = (162 << 16) | 568;
/** In Tolna's tale at the rift (rsprox 00053d5d tick 3354, ef167fcf tick 4213). */
const WIKI_WORDS = "At least what ever it is";
const RECORDED_WORDS = "At least whatever it is";
const START_PROMPT = "Start the A Soul's Bane quest?";
const STARTING_LINE = "Don't worry. I'll investigate.";
/**
 * The heads of the player's lines whose words other quests speak with another head: rsprox 00053d5d ticks 336 and 3376,
 * and rsprox.net 3226 ticks 9406 and 9410 (after the quest).
 */
const PLAYER_HEADS = new Map([
  ["Hi there.", HEAD.HAPPY],
  ["Thanks.", HEAD.NEUTRAL],
  ["Hello again. Can you tell me about this training area?", HEAD.NEUTRAL],
]);

/**
 * Player -> { api, owner, serial, playing, opens, end }: whose the boxes of their last talk are, their teleport serial as it began, what
 * its events name, the interfaces opened by the time its menu was up, and how its box is closed.
 */
const talks = new WeakMap();
/** Every owner a talk has had. */
const owners = new WeakSet();

const opensOf = (player) => player.getPacketSender().getInterruptibleInterfaceOpens();
const serialOf = (player) => player.getTeleportSerial?.();

/** Plays one variant of the quest's page, or of Tolna's own. NpcDialogues' own `cancel` ends it: none of its steps runs after that. */
function play(api, player, npc, npcId, variant, { page = PAGE, select } = {}) {
  const talk = { api, owner: undefined, serial: serialOf(player), playing: undefined, opens: Infinity, end: undefined };
  talks.set(player, talk);
  const request = { player, npc, npcId, variant: { page, variant }, select, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  talk.end = request.cancel;
  talk.owner = player.getDialogueManager().getOwner();
  if (talk.owner) watch(player, talk);
  else talks.delete(player);
}

/** A question of the quest's own: `options` are words and what they do, in turn. */
function ask(api, player, question, ...options) {
  const sender = player.getPacketSender(), owner = Object.freeze({});
  const talk = { api, owner, serial: serialOf(player), playing: undefined, opens: Infinity, end: () => sender.closeChatboxFor(owner) };
  talks.set(player, talk);
  const checked = options.map((option) => (typeof option === "function" ? () => { if (!mispicked(player)) option(); } : option));
  sender.withChatboxOwner(owner, () => api.sendMultiChatboxPrompt(player, question, ...checked));
  talk.opens = opensOf(player);
  watch(player, talk);
}

/** Looks at the talk on every tick for as long as its box is up, or left under a make menu. */
function watch(player, talk) {
  const { Task, TaskManager } = talk.api.core, sender = player.getPacketSender();
  owners.add(talk.owner);
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, talk, false); }
    execute() {
      if (talks.get(player) === talk) over(player);
      if (sender.getChatboxOwner() !== talk.owner || player.isRegistered?.() === false) { // ended, or come to its own end
        if (talks.get(player) === talk) talks.delete(player);
        this.stop();
      } else if (talks.get(player) !== talk && !sender.getSubInterfaceAt(CHATBOX_SLOT)) sender.closeChatboxFor(talk.owner); // the make menu has gone
    }
  })());
}

/** Whether a dialogue event is of the player's talk; the first one comes as it starts. */
function ours({ player, playing }) {
  const talk = talks.get(player);
  if (talk && !talk.owner) talk.playing ??= playing;
  return !!playing && talk?.playing === playing;
}

/** Whether the talk's box has been covered: by another's, by a main interface or another modal, or by an input prompt; or was, and is gone. */
function covered(player, { owner }) {
  const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
  if (chatbox >= 0 ? sender.getChatboxOwner() !== owner : player.getDialogueManager().getOwner() === owner) return true;
  return player.getInterfaceId() > 0 || sender.hasInputPrompt()
    || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && (type === 0 || type === 3));
}

/** Whether a make menu has taken the talk's place in the chatbox: nothing tells the box, and closing it would close the menu. */
const underMenu = (sender, owner) => sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHATBOX_SLOT)?.groupId !== sender.getChatboxGroupId();

/** Scene lines have no pending options. Keep guarding their old owner against late continues until the replacement goes. */
function retireUnderMenu(api, player, owner) {
  if (!underMenu(player.getPacketSender(), owner)) return false;
  const manager = player.getDialogueManager();
  if (manager.getOwner() === owner) manager.reset();
  watch(player, { api, owner });
  return true;
}

/** Ends what a talk has under a make menu, and closes nothing. A menu of the talk's is dropped by asking for it while a dialogue is up. */
function drop(player, { api, owner }) {
  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core, dialogues = player.getDialogueManager();
  dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: () => {
    MultiChatboxPrompt.getPending(player);
    dialogues.reset();
  } })), owner);
}

/** Whether the player's talk goes no further: they have left it, or something has come over it. It is ended then, and nothing else. */
function over(player) {
  const talk = talks.get(player);
  if (!talk?.owner) return !talk; // none, or one just starting
  if (!gone(player) && talk.serial === serialOf(player) && !covered(player, talk)) return false;
  talks.delete(player);
  if (underMenu(player.getPacketSender(), talk.owner)) drop(player, talk);
  else talk.end();
  return true;
}

/** The same for an option just picked: main closes everything open before it says so, and only the count tells of what opened over the menu. */
function mispicked(player) {
  const talk = talks.get(player);
  if (over(player)) return true;
  if (opensOf(player) <= talk.opens) return false;
  talks.delete(player);
  return true;
}

/** A window opened over a talk ends it on the spot, with its menu. */
function onWindow({ player }) {
  if (talks.has(player)) over(player);
}

/** Every continue, before the dialogue hears of it: one on another's box ends the talk under it, and then closes that box as it would alone. */
function onContinue(event) {
  const { player } = event;
  const talk = talks.get(player);
  const sender = player.getPacketSender(), owner = sender.getChatboxOwner();
  if (event.groupId !== sender.getChatboxGroupId()) return;
  if (!talk) {
    if (owners.has(owner) && underMenu(sender, owner)) event.handled = true; // a late one: it would close the make menu
    return;
  }
  const own = owner === talk.owner;
  if (over(player) && own) event.handled = true;
}

/** Where the recordings differ from the Wiki's words, or from another quest's head for the same words. */
function asRecorded(event) {
  const head = PLAYER_HEADS.get(event.step?.player);
  if (head !== undefined) event.expression = head;
  if (!event.text?.includes(WIKI_WORDS)) return;
  event.text = event.text.replace(WIKI_WORDS, RECORDED_WORDS);
  event.expression = HEAD.NEUTRAL_LONGER;
}

/** Last of the line handlers: what they set to follow the line's continue waits for the check, and the next line for the continue. */
function holdLine(event) {
  if (!ours(event)) return;
  asRecorded(event);
  const { player, after } = event;
  event.after = () => {
    if (!over(player)) after?.();
  };
}

/** The quest starts with this line, not with the answer three lines before it (rsprox 00053d5d tick 395, ef167fcf tick 1714). */
const starts = (event) => ours(event) && event.step?.player === STARTING_LINE;

/** An option picked: the menu is closed by then. */
function holdChoice(event) {
  if (ours(event) && mispicked(event.player)) event.end = true;
}

/** The start's answers have a full stop, which the Wiki leaves out (rsprox 00053d5d tick 384, ef167fcf tick 1703). */
function holdMenu(event) {
  if (!ours(event)) return;
  talks.get(event.player).opens = opensOf(event.player) + 1; // with the menu itself
  if (event.prompt === START_PROMPT) event.options = event.options.map((option) => ({ ...option, text: `${option.text}.` }));
}

module.exports = { AFTER_PAGE, underMenu, retireUnderMenu, play, ask, onContinue, onWindow, holdLine, holdChoice, holdMenu, starts };
