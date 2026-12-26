/**
 * The quest's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`, a forced move), dead or on
 * the way out with a teleport. The line, box, menu or pause still open then goes on to nothing: no line, no stage, no item.
 * Ours: no public recording continues such a line.
 *
 * Each talk has an owner of its own (`play`), which its lines, boxes and menus carry. Any other chatbox up in its place, of
 * whatever kind, a main interface opened over it (a bank), a make menu or a prompt ends the talk and is left as it is.
 */
const { gone } = require("../../world/ScopedTalks");

const EVENTS = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);
const LINE = "npc-dialogue:line";
const windows = require("./Windows.EthicallyAcquired");

module.exports = function createTalks(api, page) {
  const { Task, TaskManager } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  /** A talk's `playing` and `startedOn`, which its events share -> { serial, owner, cancel, watched, over }. */
  const talks = new WeakMap();
  /** Player -> the quest's talk they were last in. */
  const latest = new WeakMap();

  const serial = (player) => player.getTeleportSerial?.();

  /** The event's talk, noted as its first event comes; none for another page. */
  function talkOf({ player, playing, startedOn }) {
    const known = talks.get(startedOn) ?? talks.get(playing);
    if (!known && playing?.page !== page) return null;
    const talk = known ?? { serial: serial(player), owner: undefined, cancel: null, watched: false, over: false };
    if (!known) latest.set(player, talk);
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    return talk;
  }

  const lost = (player, talk) => talk.over || gone(player) || talk.serial !== serial(player);

  /** Whether a chatbox that is not the talk's is up, or a prompt over the talk's. */
  function displaced(player, talk) {
    const sender = player.getPacketSender();
    return windows.covered(player, talk.opens) || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner);
  }

  /**
   * Ends the talk and closes its own chatbox, and nothing that has come in its place. But a lone box of nobody's over the talk's is
   * what the player just `continued`, and that closes it (as DialogueManager.closeUnownedBox does).
   */
  function close(player, talk, continued = false) {
    const dialogues = player.getDialogueManager(), sender = player.getPacketSender();
    if (talk.over) return;
    talk.over = true;
    talk.onClose?.();
    if (windows.dropDisplaced(api, player, talk.owner)) return;
    if (talk.cancel) talk.cancel(); // NpcDialogues' own: none of the talk's steps runs after it
    else if (talk.owner !== undefined) {
      sender.closeChatboxFor(talk.owner);
      if (dialogues.getOwner() === talk.owner) dialogues.reset();
    }
    if (continued && windows.mounted(sender) && sender.getChatboxOwner() === undefined) sender.closeInterface(sender.getChatboxGroupId());
  }

  /** From the talk's first box on, a look at the player and the chat every tick until the talk is gone, ahead of any pause's own timer. */
  function watch(player, talk) {
    if (talk.watched) return;
    talk.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (lost(player, talk) || displaced(player, talk)) close(player, talk);
        const on = player.getDialogueManager().getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (!on || player.isRegistered?.() === false || talk.over) { close(player, talk); this.stop(); }
      }
      stop() {
        talk.watched = false;
        super.stop();
      }
    })());
  }

  /** Main's menu closes every interface as it is answered, so a prompt that had come over it shows in the count alone. */
  const prompted = (player, talk, name) => (name === "npc-dialogue:choice" || name === "npc-dialogue:hook")
    && player.getPacketSender().getInterruptibleInterfaceOpens() > talk.opens;

  /** Ends the talk at this event: after its `cancel` nothing follows; `end` is for one without it, still starting or in a stand-in. */
  function endAt(event) {
    const talk = talkOf(event);
    if (!talk) return;
    close(event.player, talk);
    event.handled = true;
    event.box = undefined;
    if (!talk.cancel) event.end = true;
  }

  /** Whether this event belongs to a talk that has lost its player; it is ended there. */
  function over(event, name) {
    const { player } = event, talk = player && talkOf(event);
    if (!talk) return false;
    // Every event but a line's comes from inside the talk's own chain, or from a menu it has shown.
    if (name !== LINE) talk.owner ??= player.getDialogueManager().getOwner();
    if (!lost(player, talk) && !prompted(player, talk, name)) return false;
    if (name === LINE) event.skip = true;
    else endAt(event);
    return true;
  }

  /** A line comes a few lines early, so its own check waits until it shows; the others are answered on the spot. */
  function hold(name, event) {
    const { player, before, after } = event, ended = over(event, name), talk = player && talkOf(event);
    if (!talk || ended) return;
    const checked = (then, continued = false) => () => {
      talk.owner ??= player.getDialogueManager().getOwner();
      if (lost(player, talk) || displaced(player, talk)) return close(player, talk, continued);
      watch(player, talk);
      if (!continued) talk.opens = player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
      return then?.();
    };
    if (name === "npc-dialogue:menu" || event.kind === "message") talk.opens = player.getPacketSender().getInterruptibleInterfaceOpens() + 1; // its own
    if (name === LINE) event.before = checked(before);
    else if (name === "npc-dialogue:menu" || name === "npc-dialogue:action") watch(player, talk); // may be its first box
    if (name === LINE || event.kind === "message") event.after = checked(after, true);
  }

  function covered({ player, type }) {
    const talk = latest.get(player);
    if (talk?.owner && (type === 0 || type === 3)) close(player, talk);
  }

  function checkContinue(event) {
    const { player } = event, talk = latest.get(player);
    if (!talk?.owner) return;
    const sender = player.getPacketSender();
    if (event.groupId !== sender.getChatboxGroupId() || sender.getChatboxOwner() !== talk.owner) return;
    if (lost(player, talk) || displaced(player, talk)) {
      event.handled = true;
      close(player, talk);
    } else if (talk.waiting) event.handled = true;
  }

  return {
    /** The quest's way to a dialogue event: silent for a talk that has lost its player. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => { if (!over(event, name)) handler(event); });
    },
    /** Registered once, after the quest's own listeners. */
    holdAll() {
      for (const name of EVENTS) api.onCustomEvent(name, hold.bind(null, name));
      api.onCustomEvent("interface:opened", covered);
      api.onInterfaceActionClick?.(checkContinue);
    },
    endAt,
    pause(player, line, ticks, onClose) {
      const talk = latest.get(player);
      talk.waiting = line;
      talk.onClose = onClose;
      TaskManager.submit(new api.core.CountdownTask(talk, ticks, () => {
        if (talk.over || talk.waiting !== line) return;
        const manager = player.getDialogueManager();
        if (manager.getCurrent() !== line || lost(player, talk) || displaced(player, talk)) return close(player, talk);
        talk.waiting = null;
        manager.advance();
      }));
    },
    /** Plays one of the page's transcripts with an owner, and keeps its `cancel`. Without NpcDialogues (a test of the quest alone) it has none. */
    play(player, npcId, variant, select, npc = null) {
      latest.delete(player);
      const finish = { type: "play", play: () => { if (talk) close(player, talk); return []; } };
      let talk;
      const request = {
        player, npc, npcId, variant: { page, variant }, exact: true, handled: false,
        select: (steps) => [...(select ? select(steps) : steps), finish],
      };
      api.emitCustomEvent("npc-dialogue:start", request);
      if (!request.handled) return startTranscript(api, player, npcId, page, variant, select, npc, { scoped: true });
      talk = latest.get(player);
      if (talk) {
        talk.cancel = request.cancel;
        talk.owner ??= player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
      }
      if (talk?.over) request.cancel();
      return true;
    },
  };
};
