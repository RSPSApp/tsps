/**
 * The windows Misthalin Mystery's puzzles are answered in: the riddle notes, the piano's keyboard, the message on the
 * fireplace and the gem switches behind it. A click counts only for the very window it was made on, and only while the player
 * has stayed put since that window opened. An item that holds the player or a prompt does not end it. Ours:
 * no public recording shows a late or interrupted click.
 *
 * Each registration of the quest makes its own state with `createPuzzleWindows`; the handlers below take it first.
 */
const { gone } = require("../../world/ScopedTalks");

const MAIN_TARGET = (161 << 16) | 16;
const CHAT_TARGET = (162 << 16) | 568;

const PIANO_GROUP = 554, GEM_GROUP = 555, NOTES_GROUP = 70, MESSAGE_BOX = 229, BANK_GROUP = 12;
const NOTE_CLOSE = (NOTES_GROUP << 16) | 104;
const PIANO_BUTTONS = Array.from({ length: 15 }, (_, i) => (PIANO_GROUP << 16) | (20 + i));
const GEM_BUTTONS = new Map([[19, "Sapphire"], [3, "Diamond"], [11, "Zenyte"], [23, "Emerald"], [7, "Onyx"], [15, "Ruby"]]);
const PUZZLE_BUTTONS = [...PIANO_BUTTONS, ...Array.from(GEM_BUTTONS.keys(), (child) => (GEM_GROUP << 16) | child), NOTE_CLOSE];

const CONTINUE_CHILD = 4;
const CONTINUE = (MESSAGE_BOX << 16) | CONTINUE_CHILD;
/** "No child" in a Continue: -1, which arrives from the wire as an unsigned short. */
const NO_CHILD = -1, WIRE_NO_CHILD = 0xffff;
/** What a Continue on the message names as its child: none, or its own component, as the browser client does for a static one. */
const CONTINUE_CHILDREN = new Set([NO_CHILD, WIRE_NO_CHILD, CONTINUE_CHILD]);

/**
 * `core`: api.core. `progress`: the maps of presses so far, by player, that end with the window. `press({ player, buttonId })`
 * answers a button of the open window.
 */
function createPuzzleWindows({ core, progress, press }) {
  return {
    core, progress, press,
    /** Player -> their open puzzle window. */
    open: new WeakMap(),
    /** Every window opened here, also after it has closed: a late click on one stays recognizable once its group is open again. */
    mounts: new WeakSet(),
  };
}

/**
 * Notes the window just opened and where the player stands with it. `sendInterface` always sets the interface id but mounts
 * nothing when no client is there to draw it: then the interface id alone says that the window is open.
 */
function remember(windows, player, group, owner) {
  const targetUid = owner ? CHAT_TARGET : MAIN_TARGET;
  const mount = player.getPacketSender().getSubInterfaceAt(targetUid);
  const opened = mount || owner ? mount?.groupId : player.getInterfaceId();
  if (opened !== group) return;
  if (mount) windows.mounts.add(mount);
  const puzzle = {
    group, mount, targetUid, owner, tile: player.getLocation().clone(),
    starts: player.getTeleportStarts?.(), serial: player.getTeleportSerial?.(),
    forced: player.getForceMovementGeneration?.(),
  };
  windows.open.set(player, puzzle);
  return puzzle;
}

/** Whether the player can use a puzzle at all. One on the way out is still registered until the world takes them. */
function available(player) {
  return !gone(player) && !player.isLeavingWorld?.();
}

/** Whether `puzzle` is still the player's open window and the player where they were. A bank over the message ends it. */
function isCurrent(windows, player, puzzle) {
  const sender = player.getPacketSender();
  return windows.open.get(player) === puzzle && available(player)
    && sender.getSubInterfaceAt(puzzle.targetUid) === puzzle.mount
    && (puzzle.mount || player.getInterfaceId() === puzzle.group)
    && (!puzzle.owner || (player.getDialogueManager().getOwner() === puzzle.owner
      && sender.getChatboxOwner() === puzzle.owner && player.getInterfaceId() !== BANK_GROUP))
    && puzzle.tile.equals(player.getLocation()) && puzzle.serial === player.getTeleportSerial?.()
    && puzzle.starts === player.getTeleportStarts?.()
    && puzzle.forced === player.getForceMovementGeneration?.();
}

function closeMessage(player, puzzle) {
  player.getPacketSender().closeChatboxFor(puzzle.owner, puzzle.mount);
  const manager = player.getDialogueManager();
  if (manager.getOwner() === puzzle.owner) manager.reset();
}

/** Ends the player's attempt and closes its own window, never one that has come in its place. */
function closePuzzle(windows, player) {
  const puzzle = windows.open.get(player);
  if (!puzzle) return;
  windows.open.delete(player);
  for (const presses of windows.progress) presses.delete(player);
  if (puzzle.owner) return closeMessage(player, puzzle);
  const sender = player.getPacketSender();
  if (puzzle.mount) sender.closeSubInterfaceMount(puzzle.mount);
  // An overlay in the window's place takes its mount but not the player's interface id. A newer window has set its own, or is
  // the same group and still up.
  if (player.getInterfaceId() === puzzle.group && !sender.isSubInterfaceOpen(puzzle.group)) player.setInterfaceId(-1);
}

function openPuzzle(windows, player, group) {
  if (!available(player)) return;
  closePuzzle(windows, player);
  const sender = player.getPacketSender(), under = player.getInterfaceId();
  // A window in the puzzle's place ends with its side panel and its state (a bank, a shop), which the puzzle's own close leaves alone.
  if (under >= 0) sender.closeInterface(under);
  sender.setBusyModal(false).sendInterface(group);
  return remember(windows, player, group);
}

/** The Continue of the message: `reveal` opens the switches, and only then does the message close (rsprox 1e4dc952, 1258). */
function continueMessage(windows, player, owner, reveal) {
  const puzzle = windows.open.get(player);
  if (puzzle?.owner !== owner) return;
  if (!isCurrent(windows, player, puzzle)) return closePuzzle(windows, player);
  windows.open.delete(player);
  reveal(player);
  closeMessage(player, puzzle);
}

function showMessage(windows, player, text, reveal) {
  if (!available(player)) return;
  closePuzzle(windows, player);
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = windows.core;
  const owner = {};
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new StatementDialogue(0, text))
    .add(new ActionDialogue(1, { execute: () => continueMessage(windows, player, owner, reveal) })), owner);
  remember(windows, player, MESSAGE_BOX, owner);
}

/**
 * "gameframe:ready": Play on the welcome screen has drawn the message again. The new one takes the
 * replies from here, with the checks of the first. A bank opened behind Play ends it instead.
 */
function followRedraw(windows, { player }) {
  const puzzle = windows.open.get(player);
  if (!puzzle?.owner) return;
  const sender = player.getPacketSender();
  const mount = sender.getSubInterfaceAt(CHAT_TARGET);
  if (mount?.groupId !== MESSAGE_BOX || sender.getChatboxOwner() !== puzzle.owner
      || player.getDialogueManager().getOwner() !== puzzle.owner || mount === puzzle.mount) return;
  windows.mounts.add(mount);
  puzzle.mount = mount;
  if (player.getInterfaceId() === BANK_GROUP) closePuzzle(windows, player);
}

/** "interface:opened": something else took the place of the notes, the keyboard or the switches. */
function endDisplaced(windows, { player, targetUid }) {
  const puzzle = windows.open.get(player);
  if (!puzzle || puzzle.owner || targetUid !== puzzle.targetUid) return;
  if (player.getPacketSender().getSubInterfaceAt(targetUid) !== puzzle.mount) closePuzzle(windows, player);
}

/** These static components have op 1 and no item slot, which the decoders leave out or give as -1. */
function validButton(packet) {
  return Number.isInteger(packet.widgetId)
    && packet.groupId === (packet.widgetId >>> 16)
    && packet.childId === (packet.widgetId & 0xffff)
    && packet.buttonNum === 1 && (packet.slot === undefined || packet.slot === -1);
}

/** "player:input": answers a click on a puzzle window, and drops one on a window that has gone. */
function puzzleInput(windows, event) {
  const { player, packet, clickedMount } = event;
  if (event.handled || (packet?.type !== "widget_action" && packet?.type !== "dialogue_continue")) return;
  const puzzle = windows.open.get(player);
  const packed = packet.widgetId >>> 16;
  const widget = packet.type === "widget_action";
  const split = widget ? packet.groupId : packed;
  const ours = puzzle && (packed === puzzle.group || split === puzzle.group);
  if (!windows.mounts.has(clickedMount) && !ours) return;
  // A fresh box of another feature can have the same group as a displaced one.
  if (clickedMount && !windows.mounts.has(clickedMount) && clickedMount.groupId === packed
      && split === packed && clickedMount !== puzzle?.mount) return;
  event.handled = true;
  if (!ours) return;
  // A queued click carries no mount as null. The notes close from their earlier window too: Read again only draws them anew.
  if ((clickedMount ?? undefined) !== puzzle.mount && !(packet.widgetId === NOTE_CLOSE && windows.mounts.has(clickedMount))) return;
  if (widget && !validButton(packet)) return;
  if (!isCurrent(windows, player, puzzle)) return closePuzzle(windows, player);
  if (puzzle.owner) {
    if (packet.widgetId === CONTINUE && (widget || CONTINUE_CHILDREN.has(packet.childIndex))) {
      player.getDialogueManager().handleResume(CONTINUE, NO_CHILD);
    }
  } else if (widget && PUZZLE_BUTTONS.includes(packet.widgetId)) {
    windows.press({ player, buttonId: packet.widgetId });
  }
}

module.exports = {
  PIANO_GROUP, GEM_GROUP, NOTES_GROUP, NOTE_CLOSE, GEM_BUTTONS, PUZZLE_BUTTONS,
  createPuzzleWindows, openPuzzle, isCurrent, closePuzzle, showMessage, followRedraw, endDisplaced, puzzleInput,
};
