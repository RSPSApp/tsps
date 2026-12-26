/**
 * Rag and Bone Man: a talk of the quests ends when the player is taken out of it (moved elsewhere by a teleport or
 * `moveTo`, dead, on the way out with a teleport or on a forced move), when another chatbox has come in its place, or when
 * a window has opened over it: the bank or another main modal, a creation menu or other chatbox modal, a prompt for an
 * amount or a name. Its line, box or menu closes and goes on to nothing: no line, no bone, no stage, no reward, no shop. A
 * walk closes the chat by itself. Ours: no public recording continues such a line.
 *
 * Every talk here has an owner of its own, the Wiki's pages for Fortunato and for Bone Voyage's Odd Old Man too, so only
 * its own chatbox is closed (`closeChatboxFor`). Whatever has come over it stays, and answers its own continue.
 */
const { taken } = require("../../world/Landing");

/** The page the quests' own talks name in their events (`playing`): their words are not the Wiki's. */
const PAGE = "Rag and Bone Man (recorded)";

const MAIN_MODAL = (161 << 16) | 16; // toplevel_osrs_stretch:mainmodal
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
const CREATION_MENU = 270; // skillmulti

/**
 * A talk's `startedOn`, one object for all its events -> { serial, owner, cancel }: the player's teleports as it began,
 * whose chatboxes are its own, and what ends it.
 */
const talks = new WeakMap();
/** Each player's latest talk here. */
const latest = new WeakMap();
/** The talk being started, until its first event names it. */
let opening = null;

const serialOf = (player) => player.getTeleportSerial?.();

/** Whether nothing has taken the player away since `serial`, or is taking them: a forced move only counts its teleport as it lands. */
const stillHere = (player, serial) => !taken(player) && player.getForceMovement?.() == null && serialOf(player) === serial;

/** The talk of an event, or null for one that isn't of these quests. */
function talkOf({ startedOn }) {
  if (!startedOn) return null;
  if (opening && !talks.has(startedOn)) {
    talks.set(startedOn, opening);
    opening = null;
  }
  return talks.get(startedOn) ?? null;
}

/** Whether another chatbox, with an owner or without, has come over the talk's. */
function covered(player, { owner }) {
  const sender = player.getPacketSender();
  return owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner;
}

/** Ends the talk: the runner's own cancel is `closeChatboxFor(owner)`, and a reset of the dialogue while it is this talk's. */
const end = (talk) => void talk.cancel?.();

/** Whether the talk still has the dialogue or the chatbox. */
const goingOn = (player, { owner }) => owner !== undefined
  && (player.getDialogueManager().getOwner() === owner || player.getPacketSender().getChatboxOwner() === owner);

function holds(player, talk) {
  if (!covered(player, talk) && stillHere(player, talk.serial) && !player.getPacketSender().hasInputPrompt()) return true;
  end(talk);
  return false;
}

/** Whether the event's talk goes on; it is ended here when it doesn't. Asked at every line, choice and step. */
function goesOn(event) {
  const talk = talkOf(event);
  return !talk || holds(event.player, talk);
}

/** Ends the event's talk for what takes its place on the same tick; false when it was already over. */
function finish(event) {
  const talk = talkOf(event);
  if (!talk || !holds(event.player, talk)) return false;
  end(talk);
  return true;
}

/**
 * "player:input": every continue, before the menus and the dialogue manager have it. A talk that is over ends here. The
 * continue is spent when it was for the talk's own box or menu, since a menu's answer closes every window; that of a lone box
 * over the talk goes on, and closes that box.
 */
function answered(input) {
  const { player, packet } = input;
  if (packet?.type !== "dialogue_continue") return;
  const talk = latest.get(player), sender = player.getPacketSender();
  if (!talk || !goingOn(player, talk) || packet.widgetId >>> 16 !== sender.getChatboxGroupId()) return;
  const own = sender.getChatboxOwner() === talk.owner;
  if (!holds(player, talk) && own) input.handled = true;
}

/** Whether an "interface:opened" is of a window, rather than an overlay or a panel that leaves the game going. */
const isWindow = (api, { groupId, type }) => (type === 0 || type === 3)
  && api.core.CustomInterfaceRegistry?.get(groupId)?.lifecycle?.blocksGameplay !== false;

/** "interface:opened": a window over the talk ends it on the spot, and stays. */
function windowOpened(api, event) {
  const { player, groupId, targetUid, type } = event;
  const talk = latest.get(player);
  if (!talk || !goingOn(player, talk) || !isWindow(api, event)) return;
  if (targetUid !== MAIN_MODAL && targetUid !== CHAT_MODAL) return;
  end(talk);
  const sender = player.getPacketSender();
  if (targetUid === MAIN_MODAL || sender.getSubInterfaceAt(CHAT_MODAL)) return;
  // It had been put where the talk's box was, and went with it: it is put there again, before its opener fills it.
  const menu = groupId === CREATION_MENU ? player.getCreationMenu() : null;
  if (menu) sender.sendCreationMenu(menu);
  if (!sender.getSubInterfaceAt(CHAT_MODAL)) sender.sendInterfaceDisplayState(CHAT_MODAL, false).sendSubInterface(CHAT_MODAL, groupId, type);
}

/** "interface:closed": a box that had come over the talk's took its place, so with it gone nothing is left to continue. */
function boxClosed({ player }) {
  const talk = latest.get(player);
  if (talk?.owner && player.getPacketSender().getChatboxGroupId() < 0 && player.getDialogueManager().getOwner() === talk.owner) end(talk);
}

/** A look at the talk on every tick, for what ends it without a word: a move, a prompt, another feature's box. */
function watch(api, player, talk) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, talk, false); }
    execute() {
      if (!player.isRegistered() || !goingOn(player, talk) || !holds(player, talk)) this.stop();
    }
  })());
}

/** Holds the talk that `play` starts, given its cancel; false when none came of it. */
function hold(api, player, play) {
  const talk = { serial: serialOf(player), owner: undefined, cancel: null };
  opening = talk;
  try {
    talk.cancel = play();
  } finally {
    opening = null;
  }
  if (!talk.cancel) return false;
  talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
  if (talk.owner) {
    latest.set(player, talk);
    watch(api, player, talk);
  }
  return true;
}

/** Plays the quests' own steps as one talk. */
function start(api, { player, npc, npcId }, steps) {
  const { startDialogue } = require("../../npcs/NpcDialogues.plugin.js");
  const definition = api.core.NpcDefinition.forId(npcId);
  const context = { player, npc, npcId, definition, pages: [], playing: Object.freeze({ page: PAGE }) };
  return hold(api, player, () => startDialogue(api, { player, npc, npcId, definition, explicit: true }, steps, {}, context));
}

/** Plays the NPC's Wiki page, the variant the quests choose, as Talk-to would but with an owner of its own. */
function startPage(api, { player, npc, npcId }) {
  const request = { player, npc, npcId };
  return hold(api, player, () => {
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.cancel;
  });
}

module.exports = { CHAT_MODAL, CREATION_MENU, PAGE, answered, boxClosed, finish, goesOn, isWindow, serialOf, start, startPage, stillHere, windowOpened };
