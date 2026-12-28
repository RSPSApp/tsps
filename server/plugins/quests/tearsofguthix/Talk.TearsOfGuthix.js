/**
 * Every talk with Juna, in the quest and after it, ends when a teleport, a death or any other move takes the player out of
 * it: the line or menu still on screen then goes on to nothing. A walk closes the chat by itself.
 * Ours: no public recording continues such a line.
 */
const { taken } = require("../../world/Landing");

/** The quest's transcript, and Juna's own after it. */
const QUEST_PAGE = "Tears of Guthix";
const JUNA_PAGE = "Juna";
const PAGES = new Set([QUEST_PAGE, JUNA_PAGE]);

/** A talk (its `startedOn`, or a menu event's `history`: one object for all its events) -> the player's teleport serial then. */
const talks = new WeakMap();

const serialOf = (player) => player.getTeleportSerial?.();
/** A hook event names no page, but its talk has been seen. */
const ours = ({ playing, startedOn }) => PAGES.has(playing?.page) || (!!startedOn && talks.has(startedOn));

function lost({ player, startedOn, history }) {
  if (taken(player)) return true;
  const talk = startedOn ?? history;
  if (!talk) return false;
  if (!talks.has(talk)) talks.set(talk, serialOf(player));
  return talks.get(talk) !== serialOf(player);
}

/** Last of the line handlers: what they set to follow the line's continue waits for the check. */
function holdLine(event) {
  if (!ours(event)) return;
  lost(event); // the talk's first event notes where it stands
  const { player, after } = event;
  event.after = () => {
    if (!lost(event)) return after?.();
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  };
}

/** First of each choice, hook and action handler: true when the talk ends there. */
function endsAt(event) {
  if (!ours(event) || !lost(event)) return false;
  event.handled = true;
  event.end = true;
  return true;
}

function holdMenu(event) {
  if (ours(event) && lost(event)) event.handled = true;
}

module.exports = { QUEST_PAGE, JUNA_PAGE, holdLine, endsAt, holdMenu };
