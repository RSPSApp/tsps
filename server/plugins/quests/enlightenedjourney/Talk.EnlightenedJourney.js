/**
 * Every talk of Enlightened Journey and of Auguste's page ends when a teleport, a death or any other move takes the player
 * out of it: the line, menu or box still on screen then goes on to nothing. A walk closes the chat by itself.
 * Ours: no public recording continues such a line.
 */
const { taken } = require("../../world/Landing");

/** `pages`: the transcripts guarded. `inScene(player)`: null outside a scene, else whether the scene still goes on. */
function createTalkGuard({ pages, inScene }) {
  /** A talk (its `startedOn`, or a menu event's `history`: one object for all its events) -> the player's teleport serial while it goes on. */
  const talks = new WeakMap();
  const ours = ({ playing }) => pages.has(playing?.page);
  const serialOf = (player) => player.getTeleportSerial?.();

  /** Whether the talk of this dialogue event has lost its player. A scene moves them itself and answers for its own lines. */
  function lost({ player, startedOn, history }) {
    const talk = startedOn ?? history;
    const scene = inScene(player);
    if (scene !== null) return !scene;
    if (taken(player)) return true;
    if (!talk) return false;
    if (!talks.has(talk)) talks.set(talk, serialOf(player));
    return talks.get(talk) !== serialOf(player);
  }

  /** The talk's own move (the plank, the way out of the woods): it goes on from there. */
  function carried({ player, startedOn }) {
    if (startedOn) talks.set(startedOn, serialOf(player));
  }

  function end(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** Runs `then` on a continue, or ends a talk that has lost its player. */
  function goOn(event, then) {
    if (lost(event)) end(event.player);
    else then?.();
  }

  /** Last of the quest's line handlers: whatever they set to follow the line's continue waits for the check. */
  function holdLine(event) {
    if (!ours(event)) return;
    lost(event); // the talk's first event notes where it stands
    const { after } = event;
    event.after = () => goOn(event, after);
  }

  /** First of its choice, hook and action handlers: true when the talk ends there. */
  function endsAt(event) {
    if (!lost(event)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  /** A long menu's "More..." asks for its next page here, without a choice. */
  function holdMenu(event) {
    if (ours(event) && lost(event)) event.handled = true;
  }

  return { holdMenu, lost, carried, goOn, holdLine, endsAt };
}

module.exports = { createTalkGuard };
