/**
 * Every talk of The Hand in the Sand, and Betty's page after it, ends when a teleport, a death or any other move takes the
 * player out of it: the line, box or menu still on screen then goes on to nothing. A walk closes the chat by itself.
 * Ours: no public recording continues such a line.
 */
const { taken } = require("../../world/Landing");

/** A forced move has the player: they are as good as gone, and the landing comes ticks later. */
const forced = (player) => player.getForceMovement?.() != null;

/** `pages`: the transcripts guarded. `inScene(player)`: whether a scene that answers for its own lines has the player. */
function createTalkGuard({ pages, inScene }) {
  /** A talk (its `startedOn`, or a menu event's `history`: one object for all its events) -> the player's teleport serial while it goes on. */
  const talks = new WeakMap();
  const ours = ({ playing }) => pages.has(playing?.page);
  const serialOf = (player) => player.getTeleportSerial?.() ?? 0;

  /** The serial a talk seen for the first time goes on with; none when the player has already left the tile it began on. */
  function firstSerial(player, startedOn) {
    return startedOn && !startedOn.equals(player.getLocation()) ? null : serialOf(player);
  }

  /** Whether the talk of this dialogue event has lost its player. */
  function lost({ player, startedOn, history }) {
    if (inScene(player)) return false;
    if (taken(player) || forced(player) || player.isRegistered?.() === false) return true;
    const talk = startedOn ?? history;
    if (!talk) return false;
    if (!talks.has(talk)) talks.set(talk, firstSerial(player, startedOn));
    return talks.get(talk) !== serialOf(player);
  }

  /** The talk's own move (the sandpit scene, back at the bell): it goes on from there. */
  function carried(player, startedOn) {
    if (startedOn) talks.set(startedOn, serialOf(player));
  }

  function end(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** Ends a talk at a box's continue, after which the page would go on: none of its later lines or boxes play. */
  function giveUp({ player, startedOn }) {
    if (startedOn) talks.set(startedOn, null);
    end(player);
  }

  /** Wraps what the event's handlers set to follow the continue of its line or box: a talk that has lost its player ends there. */
  function holdContinue(event) {
    const { after } = event;
    event.after = () => {
      if (lost(event)) end(event.player);
      else after?.();
    };
  }

  /** Before the quest's own line handlers: true, and the line left out, when the talk ended at the box before it. */
  function skips(event) {
    if (!ours(event) || !lost(event)) return false;
    event.skip = true;
    return true;
  }

  /** Before the quest's own choice, hook and action handlers: true when the talk ends there. */
  function endsAt(event) {
    if (!lost(event)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  return { ours, lost, carried, end, giveUp, holdContinue, skips, endsAt };
}

module.exports = { createTalkGuard, forced };
