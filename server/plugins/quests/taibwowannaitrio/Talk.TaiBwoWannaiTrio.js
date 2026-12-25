/**
 * The quest's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`), dead or on the way out
 * with a teleport. The line, box, menu or pause still open then goes on to nothing: no line, no stage, no item, no XP, no
 * hunt. A walk closes the chat by itself. Ours: no public recording continues such a line.
 *
 * Every talk of the five is guarded, on the quest's page or on a page of their own. The units listen through `listen`, which
 * is silent for a talk that is over; `hold`, after the last of them, puts the same check on what follows each continue.
 *
 * A talk the quest plays has an owner of its own (`t.play`), which its boxes and menus carry. Any other chatbox up in its place,
 * of whatever kind (a dialogue, a lone message or item box, a menu), ends the talk and is left as it is.
 */
module.exports = function createTalks(api, t) {
  /** A talk (the `playing` its events share, and the `startedOn` its hooks have instead) -> { serial, owner, watched }: where it goes on, and whose chatboxes are its own. */
  const talks = new WeakMap();
  /** Player -> the talk they are in, whoever it is with. */
  const latest = new WeakMap();
  const NAMES = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);
  const PARTNERS = new Set(Object.values(t.NPC).flat());

  const { Task, TaskManager } = api.core;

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

  /** Whether a chatbox that is not the talk's is up. A talk with no owner yet, or on a page of their own, can't tell. */
  function displaced(player, talk) {
    const sender = player.getPacketSender();
    return talk.owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner;
  }

  /** Ends the talk's own dialogue, and nothing that has come in its place. */
  function drop(player, talk) {
    const dialogues = player.getDialogueManager();
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
  }

  /** Closes the talk's chat, and only that: a bank opened since stays, and so does another's box. */
  function close(player, talk) {
    const sender = player.getPacketSender();
    const chatbox = sender.getChatboxGroupId();
    const own = chatbox >= 0 && !displaced(player, talk);
    drop(player, talk);
    if (own) sender.closeInterface(chatbox);
  }

  /**
   * From the talk's first box on, a look at the chat on every tick until the talk is gone. It is there before any pause's own
   * timer, so a pause displaced is over before it could go on.
   */
  function watch(player, talk) {
    const dialogues = player.getDialogueManager();
    talk.owner ??= dialogues.getOwner();
    if (talk.owner === undefined || talk.watched) return;
    talk.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (displaced(player, talk)) drop(player, talk);
        const on = dialogues.getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (!on || player.isRegistered?.() === false) this.stop();
      }
      stop() { talk.watched = false; super.stop(); }
    })());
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
    const { player, before, after } = event;
    if (over(event)) {
      if (name !== "npc-dialogue:line") return close(player, talkOf(event));
    } else if (!guarded(event)) return undefined;
    const talk = talkOf(event);
    const checked = (then) => () => {
      if (lost(player, talk) || displaced(player, talk)) return close(player, talk);
      watch(player, talk);
      return then?.();
    };
    if (name === "npc-dialogue:line") event.before = checked(before);
    // These two come inside the talk's own dialogue, and may be its first box.
    else if (name === "npc-dialogue:menu" || name === "npc-dialogue:action") watch(player, talk);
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
    /**
     * A check for later: whether the talk of `event` still goes on, with its player there. Its own chat, not any: neither
     * another dialogue nor another chatbox has come since.
     */
    going(event) {
      const { player } = event;
      const talk = talkOf(event);
      const dialogues = player.getDialogueManager();
      const owner = dialogues.getOwner();
      talk.owner ??= owner;
      return () => dialogues.isActive() && dialogues.getOwner() === owner && !displaced(player, talk) && latest.get(player) === talk && !lost(player, talk);
    },
    /** The same for whether it has lost its player (moved, teleporting or dead), the talk open or not. */
    lost(event) {
      const talk = talkOf(event);
      return () => lost(event.player, talk);
    },
  };
};
