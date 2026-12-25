/**
 * Every talk, menu and box of Pandemonium's page ends when a teleport, a death or any other move takes the player out of it:
 * what is still on screen then moves nothing on, gives nothing and opens nothing. A walk closes the chat by itself.
 * Ours: no public recording continues such a line. As world/LastClick.js, but a talk may carry the player on with it.
 *
 * The quest's talks have an owner of their own (`scoped`), which their boxes and menus carry. Any other chatbox up in its place,
 * of whatever kind (a dialogue, a lone message or item box, a menu), ends the talk and is left as it is.
 */

/** Whether the chatbox is that of the talk or scene `owner`: no other dialogue, lone box or menu has come over it. */
function holdsChat(player, owner) {
  return player.getDialogueManager().getOwner() === owner && player.getPacketSender().getChatboxOwner() === owner;
}

/** Closes the chat of the talk or scene `owner`, and nothing that has come in its place. */
function closeChat(player, owner) {
  const manager = player.getDialogueManager();
  player.getPacketSender().closeChatboxFor(owner);
  if (manager.getOwner() === owner) manager.reset();
}

/** As world/LastClick.js: the player may stand a tile or two off. */
const STILL_THERE = 3;

/** `page`: the transcript guarded. `settled(player)`: alive, logged in and not on a teleport. */
function createTalkGuard({ page, settled, tasks: { Task, TaskManager } }) {
  /** A talk, under the objects all its events share (`playing`; `startedOn` for its hooks) -> where the player has it, and its owner. */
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

  /** Whether a chatbox that is not the talk's is up. A talk without an owner can't tell. */
  function displaced(player, { owner }) {
    const sender = player.getPacketSender();
    return owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner;
  }

  /**
   * From the talk's first line, box or menu on, a look at the chat on every tick until the talk is gone. It is there before any
   * pause's or held box's own timer, so one displaced is over before it could go on.
   */
  function watch(player, place) {
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    place.owner ??= manager.getOwner();
    const { owner } = place;
    if (owner === undefined || place.watched) return;
    place.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, place, false); }
      execute() {
        if (displaced(player, place)) {
          place.over = true;
          if (manager.getOwner() === owner) manager.reset();
        }
        if (!player.isRegistered() || (manager.getOwner() !== owner && sender.getChatboxOwner() !== owner)) this.stop();
      }
      stop() {
        place.watched = false;
        super.stop();
      }
    })());
  }

  /** Whether the talk of this dialogue event has lost its player, or its chatbox to another. */
  function lost(event) {
    const { player } = event, place = placeOf(event);
    if (!place) return false;
    if (displaced(player, place)) place.over = true;
    if (place.over) return true;
    const { serial, tile } = standing(player);
    return !settled(player) || serial !== place.serial || tile.getZ() !== place.tile.getZ()
      || Math.max(Math.abs(tile.getX() - place.tile.getX()), Math.abs(tile.getY() - place.tile.getY())) > STILL_THERE;
  }

  /** The talk's own trip (Jim's, to the shipyard): it goes on where that took the player. */
  function carried(event) {
    const place = Object.assign(placeOf(event) ?? {}, standing(event.player));
    for (const key of keysOf(event)) talks.set(key, place);
  }

  function close(event) {
    const { player } = event, owner = placeOf(event)?.owner ?? player.getDialogueManager().getOwner();
    if (owner !== undefined) return closeChat(player, owner);
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** First of the quest's line handlers: true for a line that is not to be shown any more. */
  function skipsLine(event) {
    if (!ours(event) || !lost(event)) return false;
    event.skip = true;
    return true;
  }

  /** What `event` has to run later waits for the check. */
  const checked = (event, then) => () => (lost(event) ? close(event) : then?.());

  /** Last of them: whatever comes with the line, and whatever follows its continue. */
  function holdLine(event) {
    if (!ours(event) || event.skip) return;
    const { before, after } = event;
    event.before = checked(event, () => {
      watch(event.player, placeOf(event));
      before?.();
    });
    event.after = checked(event, after);
  }

  /** Last of the action handlers: a box may be the talk's first, and what follows it waits for the check too. */
  function holdAction(event) {
    if (!ours(event) || event.end) return;
    const place = placeOf(event);
    if (place) watch(event.player, place);
    if (event.kind === "message") event.after = checked(event, event.after);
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
    if (!ours(event)) return;
    if (!lost(event)) {
      const place = placeOf(event);
      if (place) watch(event.player, place);
      return;
    }
    event.handled = true;
    close(event);
  }

  return { isOurs: ours, carried, skipsLine, holdLine, holdAction, endsAt, holdChoice, holdMenu };
}

module.exports = { createTalkGuard, holdsChat, closeChat };
