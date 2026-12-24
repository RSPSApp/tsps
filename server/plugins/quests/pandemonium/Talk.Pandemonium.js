/**
 * Every talk, menu and box of Pandemonium's page ends when a teleport, a death or any other move takes the player out of it:
 * what is still on screen then moves nothing on, gives nothing and opens nothing. A walk closes the chat by itself.
 * Ours: no public recording continues such a line. As world/LastClick.js, but a talk may carry the player on with it.
 */

/** As world/LastClick.js: the player may stand a tile or two off. */
const STILL_THERE = 3;

/** `page`: the transcript guarded. `settled(player)`: alive, logged in and not on a teleport. */
function createTalkGuard({ page, settled }) {
  /** A talk, under the objects all its events share (`playing`; `startedOn` for its hooks) -> where the player has it. */
  const talks = new WeakMap();
  const ours = ({ playing }) => playing?.page === page;
  const standing = (player) => ({ serial: player.getTeleportSerial?.(), tile: player.getLocation().clone() });
  const keysOf = ({ startedOn, playing }) => [startedOn, playing].filter((key) => key && typeof key === "object");

  /** Where the event's talk goes on; its first event, as it opens, notes it. Null for an event of no talk. */
  function placeOf(event) {
    const keys = keysOf(event);
    if (!keys.length) return null;
    const place = keys.map((key) => talks.get(key)).find(Boolean) ?? standing(event.player);
    for (const key of keys) talks.set(key, place);
    return place;
  }

  /** Whether the talk of this dialogue event has lost its player. */
  function lost(event) {
    const { player } = event, place = placeOf(event);
    if (!place) return false;
    const { serial, tile } = standing(player);
    return !settled(player) || serial !== place.serial || tile.getZ() !== place.tile.getZ()
      || Math.max(Math.abs(tile.getX() - place.tile.getX()), Math.abs(tile.getY() - place.tile.getY())) > STILL_THERE;
  }

  /** The talk's own trip (Jim's, to the shipyard): it goes on where that took the player. */
  function carried(event) {
    const place = standing(event.player);
    for (const key of keysOf(event)) talks.set(key, place);
  }

  function close(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** First of the quest's line handlers: true for a line that is not to be shown any more. */
  function skipsLine(event) {
    if (!ours(event) || !lost(event)) return false;
    event.skip = true;
    return true;
  }

  /** Last of them: whatever follows the line's continue waits for the check. */
  function holdLine(event) {
    if (!ours(event) || event.skip) return;
    const { after } = event;
    event.after = () => (lost(event) ? close(event.player) : after?.());
  }

  /** For its choices, hooks and actions: true when the talk ends there. */
  function endsAt(event) {
    if (!lost(event)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  function holdChoice(event) {
    if (ours(event)) endsAt(event);
  }

  /** A menu about to be drawn, after a box or by its "More...". */
  function holdMenu(event) {
    if (!ours(event) || !lost(event)) return;
    event.handled = true;
    close(event.player);
  }

  return { isOurs: ours, carried, skipsLine, holdLine, endsAt, holdChoice, holdMenu };
}

module.exports = { createTalkGuard };
