/**
 * Every talk of The Fremennik Trials ends when a teleport, a death or any other move takes the player out of it: the
 * line, menu or box still on screen then goes on to nothing. A walk closes the chat by itself.
 *
 * Each talk also has an owner of its own (npc-dialogue:start's), and its chatboxes with it. One continued with another's
 * chatbox laid over it, of whatever kind, ends there too: the other's box stays as it is, and so does a bank or any other
 * window. An overhead line has no chatbox, so with none open the talk goes on.
 * Ours: no public recording continues such a line.
 */
const { taken } = require("../../world/Landing");

/** A forced move has the player: its landing, which counts as a move, comes ticks later. */
const forced = (player) => player.getForceMovement?.() != null;

/** Whether a death, a teleport or a forced move has the player. */
const away = (player) => taken(player) || forced(player);

/** Called as a talk or a step starts: the check for its end, whether nothing (a death, a teleport, a move) has taken the player since. */
function staying(player) {
  const serial = player.getTeleportSerial?.();
  return () => !away(player) && player.getTeleportSerial?.() === serial;
}

/** As a chat's own continue runs: whether the chatbox on screen is another's, laid over it. */
function displaced(player) {
  const sender = player.getPacketSender();
  return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== player.getDialogueManager().getOwner();
}

/** Closes the chat of `owner` (the running one's), and nothing that is not its own. */
function closeOwn(player, owner = player.getDialogueManager().getOwner()) {
  const manager = player.getDialogueManager(), sender = player.getPacketSender();
  if (owner) sender.closeChatboxFor(owner);
  // A talk another plugin started may have none, and then neither has its line.
  else if (manager.isActive() && sender.getChatboxGroupId() >= 0 && !sender.getChatboxOwner()) sender.closeInterface(sender.getChatboxGroupId());
  if (manager.getOwner() === owner) manager.reset();
}

/** A talk (`playing`, one object for all its dialogue events) -> { here: its {@link staying}, request: the npc-dialogue:start it came by, whose `cancel` ends it }. */
const talks = new WeakMap();
/** Player -> the talk they had last: a hook event does not name its own. */
const last = new WeakMap();

/** Starts a talk with an owner of its own: `request` as npc-dialogue:start takes it. Whether it plays. */
function startTalk(api, request) {
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

/** One variant of a page, by `npcId` (and `npc`, where it stands there), or only the steps `select` keeps. */
function playTalk(api, player, npcId, page, variant, select, npc) {
  return startTalk(api, { player, npc, npcId, variant: { page, variant }, exact: true, select });
}

/**
 * A Talk-to that `ours(event)` says this quest has a talk for starts it the same way; any other is left to whoever answers it.
 * Registered after every quest, so one that answers itself comes first, and after NpcDialogues, so a talk just started, by whichever plugin, has had its first events by then.
 */
function followTalks(api, ours) {
  api.onCustomEvent("npc-dialogue:start", (request) => {
    const talk = request.handled && last.get(request.player);
    if (talk) talk.request ??= request;
  });
  api.onNpcInteraction((event) => {
    const { player, npc, npcId, clickType, definition } = event;
    if (event.handled || !/^talk-to$/i.test(definition?.getActions?.()?.[clickType - 1] ?? "") || !ours(event)) return;
    if (startTalk(api, { player, npc, npcId })) event.handled = true;
  });
}

/** Ends a talk: nothing of it goes on, whatever step it is at. */
function end(player, talk) {
  if (talk?.request?.cancel) talk.request.cancel();
  else closeOwn(player);
}

/** Ends the player's talk, the one whose step or line is running. */
const endTalk = (player) => end(player, last.get(player));

/** `guards(page)`: whether that transcript page is this guard's. */
function createTalkGuard(guards) {
  const guarded = ({ player, playing }) => Boolean(player) && guards(playing?.page);

  /** Whether the talk of this dialogue event has lost its player; the talk's first event notes where it stands. */
  function lost(event) {
    if (!guarded(event)) return false;
    const { player, playing } = event;
    if (!talks.has(playing)) talks.set(playing, { here: staying(player), request: null });
    last.set(player, talks.get(playing));
    return !talks.get(playing).here();
  }

  /** First of the choice and action handlers: true when the talk ends there. */
  function endsAt(event) {
    if (!lost(event)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  /** The same for a hook, which belongs to the player's last talk. */
  function endsHook(event) {
    const talk = last.get(event.player);
    if (!talk || talk.here()) return false;
    event.end = true;
    return true;
  }

  /** First of the line handlers: true when the line is not said. */
  function skips(event) {
    if (!lost(event)) return false;
    event.skip = true;
    return true;
  }

  /** `then`, unless the talk is `over` by its turn; it is ended there. */
  const unless = (over, event, then) => () => {
    if (over(event)) end(event.player, talks.get(event.playing));
    else then?.();
  };
  const covered = ({ player }) => displaced(player);

  /** Last of the line and action handlers: whatever they set to follow a line's or a box's continue waits for the check. */
  function holdLine(event) {
    if (event.skip || !guarded(event)) return;
    event.after = unless((e) => lost(e) || covered(e), event, event.after);
  }

  /**
   * The same for a talk whose last line another plugin follows itself, after this (a ferryman's): that plugin has its own
   * answer to a player who has left, so a continue only looks for another's box, and the next line for the player.
   */
  function checkLine(event) {
    if (event.skip || !guarded(event)) return;
    const { before } = event;
    event.before = unless(lost, event, () => {
      before?.();
      if (event.after) event.after = unless(covered, event, event.after);
    });
    event.steps = [{ type: "play", play: unless(covered, event) }, ...(event.steps ?? [])];
  }

  /** A menu is not drawn, nor a long one's next page. */
  function holdMenu(event) {
    if (!lost(event)) return;
    event.handled = true;
    end(event.player, talks.get(event.playing));
  }

  return { lost, endsAt, endsHook, skips, holdLine, checkLine, holdMenu };
}

module.exports = { createTalkGuard, forced, away, staying, displaced, closeOwn, endTalk, playTalk, startTalk, followTalks };
