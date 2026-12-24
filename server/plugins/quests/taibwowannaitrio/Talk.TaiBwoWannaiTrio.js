/**
 * The quest's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`), dead or on the way out
 * with a teleport. The line, box, menu or pause still open then goes on to nothing: no line, no stage, no item, no XP, no
 * hunt. A walk closes the chat by itself. Ours: no public recording continues such a line.
 *
 * Every talk of the five is guarded, on the quest's page or on a page of their own. The units listen through `listen`, which
 * is silent for a talk that is over; `hold`, after the last of them, puts the same check on what follows each continue.
 */
module.exports = function createTalks(api, t) {
  /** A talk (the `playing` its events share, and the `startedOn` its hooks have instead) -> { serial }: where it goes on. */
  const talks = new WeakMap();
  /** Player -> the talk they are in, whoever it is with. */
  const latest = new WeakMap();
  const NAMES = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);
  const PARTNERS = new Set(Object.values(t.NPC).flat());

  const serial = (player) => player.getTeleportSerial?.();

  /** The talk of a dialogue event, noted with the teleports so far as its first event comes: that is as it starts. */
  function talkOf({ player, playing, startedOn }) {
    const talk = talks.get(playing ?? startedOn) ?? { serial: serial(player) };
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    latest.set(player, talk);
    return talk;
  }

  const lost = (player, talk) => t.leaving(player) || talk.serial !== serial(player);
  const guarded = ({ playing, npcId }) => playing?.page === t.PAGE || PARTNERS.has(npcId);

  /** Closes the chat, and only that: a bank opened since stays. */
  function close(player) {
    const sender = player.getPacketSender();
    const chatbox = sender.getChatboxGroupId?.() ?? -1;
    player.getDialogueManager().reset();
    if (chatbox >= 0) sender.closeInterface(chatbox);
  }

  /** Whether this event belongs to a talk that has lost its player; it is ended there. */
  function over(event) {
    if (!event.player) return false;
    const talk = talkOf(event);
    if (!guarded(event) || !lost(event.player, talk)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  /** A line comes a few lines early, so its own check waits until it shows; the others are answered on the spot. */
  function hold(event, name) {
    if (over(event)) {
      if (name !== "npc-dialogue:line") return close(event.player);
    } else if (!guarded(event)) return undefined;
    const { player, before, after } = event;
    const talk = talkOf(event);
    const checked = (then) => () => (lost(player, talk) ? close(player) : then?.());
    if (name === "npc-dialogue:line") event.before = checked(before);
    if (name === "npc-dialogue:line" || event.kind === "message") event.after = checked(after);
    return undefined;
  }

  return {
    /** The units' way to a dialogue event. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        if (!over(event)) handler(event);
      });
    },
    /** Registered once, after every unit's own. */
    holdAll() {
      for (const name of NAMES) api.onCustomEvent(name, (event) => hold(event, name));
    },
    /** The quest itself has moved the player and brought them back: the talk goes on from here. */
    carried(event) {
      talkOf(event).serial = serial(event.player);
    },
    /** A check for later: whether the talk of `event` still goes on, with its player there. */
    going(event) {
      const { player } = event;
      const talk = talkOf(event);
      return () => player.getDialogueManager().isActive() && latest.get(player) === talk && !lost(player, talk);
    },
    /** The same for whether it has lost its player (moved, teleporting or dead), the talk open or not. */
    lost(event) {
      const talk = talkOf(event);
      return () => lost(event.player, talk);
    },
    close,
  };
};
