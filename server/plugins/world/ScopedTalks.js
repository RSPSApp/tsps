/**
 * Talks that end when the player is taken out of them (Scorpion Catcher's, Velrak's and Abbot Langley's): dead,
 * teleporting, in a forced move or moved elsewhere. The line, box, menu or pause still open then goes on to nothing. A walk
 * closes the chat by itself. Ours: no public recording continues such a line.
 *
 * Each talk is played with an owner (`play`), which its boxes and menus carry. Any other chatbox up in its place, of whatever
 * kind, ends the talk and is left as it is: a click on it is that box's own, also on the tick it opened.
 */
const { taken } = require("./Landing");

const EVENTS = ["line", "menu", "choice", "hook", "action"].map((name) => `npc-dialogue:${name}`);

/** Dead, teleporting, out of the world, or in a forced move that has yet to land. */
function gone(player, opts) {
  if (taken(player)) return true;
  const move = player.getForceMovement?.();
  return (move != null && move !== opts?.ownedMove) || player.isRegistered?.() === false;
}

/** `pages`: the transcripts guarded. */
function createTalks(api, pages) {
  const { Task, TaskManager } = api.core;
  const guarded = new Set(pages);
  /** The tile a talk started on, one object for all its events -> { player, serial, owner, watched, over }. */
  const talks = new WeakMap();
  /** Player -> their latest guarded talk. */
  const latest = new WeakMap();

  /** The event's talk, noted as its first event comes; none for a page that is not guarded. */
  function talkOf({ player, startedOn, playing }) {
    const known = talks.get(startedOn);
    if (known || !startedOn || !guarded.has(playing?.page)) return known;
    const talk = { player, serial: player.getTeleportSerial?.(), owner: undefined, watched: false, over: false };
    talks.set(startedOn, talk);
    latest.set(player, talk);
    return talk;
  }

  /** Whether a chatbox that is not the talk's is up. */
  function displaced({ player, owner }) {
    const sender = player.getPacketSender();
    return owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner;
  }

  const lost = (talk) => talk.over || gone(talk.player) || talk.serial !== talk.player.getTeleportSerial?.() || displaced(talk);

  /** Ends the talk and closes its chatbox, and nothing that has come in its place. */
  function end(talk) {
    const { player, owner } = talk, manager = player.getDialogueManager();
    talk.over = true;
    if (owner !== undefined) player.getPacketSender().closeChatboxFor(owner);
    if (manager.getOwner() === owner) manager.reset();
  }

  /**
   * From the talk's first box on, a look at the chat on every tick until the talk is gone. It is there before any pause's own
   * timer, so a pause displaced is over before it could go on.
   */
  function watch(talk) {
    const { player } = talk, manager = player.getDialogueManager();
    if (talk.owner === undefined || talk.watched) return;
    talk.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (displaced(talk)) end(talk);
        const on = manager.getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (talk.over || !on || player.isRegistered?.() === false) this.stop();
      }
      stop() {
        talk.watched = false;
        super.stop();
      }
    })());
  }

  /** Notes whose the talk is: called from its own chain, or once that is known. */
  function note(talk) {
    talk.owner ??= talk.player.getDialogueManager().getOwner();
  }

  /** What follows a box, or comes with a line, waits for the check. */
  const checked = (talk, then) => () => {
    note(talk);
    if (lost(talk)) return end(talk);
    watch(talk);
    return then?.();
  };

  /** Last of the listeners. A line comes a few lines early, so its check waits until it shows; the others are answered here. */
  function hold(name, event) {
    const talk = talkOf(event);
    if (!talk) return;
    if (name === "npc-dialogue:line") {
      event.before = checked(talk, event.before);
      event.after = checked(talk, event.after);
      return;
    }
    note(talk);
    if (lost(talk)) {
      event.handled = true;
      event.end = true;
      end(talk);
      return;
    }
    // A menu or a box may be the talk's first.
    if (name !== "npc-dialogue:choice") watch(talk);
    if (event.kind === "message") event.after = checked(talk, event.after);
  }

  /** Runs before a Continue is answered: a talk whose chat another box has taken is over, and the click is that box's. */
  function yieldToOther({ player }) {
    const talk = latest.get(player);
    if (talk && !talk.over && displaced(talk)) end(talk);
  }

  return {
    /** The caller's way to a dialogue event: silent for a talk that has lost its player. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        const talk = talkOf(event);
        if (!talk || !lost(talk)) handler(event);
      });
    },
    /** Registered once, after every listener. */
    holdAll() {
      for (const name of EVENTS) api.onCustomEvent(name, hold.bind(null, name));
      api.onInterfaceActionClick(yieldToOther);
    },
    /** A Talk-to, with whichever page and variant it would have had, played with an owner. */
    play(event) {
      const { player, npc, npcId, clickType, definition } = event;
      const action = definition?.getActions?.()?.[(clickType ?? 1) - 1];
      if (event.handled || (action && action !== "Talk-to")) return;
      const request = { player, npc, npcId, handled: false };
      api.emitCustomEvent("npc-dialogue:start", request);
      if (request.handled) event.handled = true;
    },
    /** A check for later: whether the event's talk still goes on, with its player there and no other chat in its place. */
    going(event) {
      const talk = talkOf(event);
      return () => !lost(talk) && talk.player.getDialogueManager().getOwner() === talk.owner;
    },
  };
}

module.exports = { createTalks, gone };
