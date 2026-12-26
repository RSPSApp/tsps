/**
 * At First Light's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`, a forced move), dead or
 * on the way out with a teleport. The line, box, menu or pause still open then goes on to nothing: no line, no stage, no item.
 * Ours: no public recording continues such a line.
 *
 * Each talk has an owner of its own (`play`), which its lines, boxes and menus carry. Any other chatbox up in its place, of
 * whatever kind, or a main interface opened over it (a bank), ends the talk and is left as it is.
 */
module.exports = function createTalks(api, { page: PAGE, ownPages }) {
  const { CountdownTask, Task, TaskManager } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  const { taken } = require("../../world/Landing");

  /** A talk (the `playing` its events share, and the `startedOn` its hooks have instead) -> { serial, ours, owner, cancel, watched, over }. */
  const talks = new WeakMap();
  /** The talk each player was last in. */
  const latest = new WeakMap();
  const MAIN_MODAL_TARGET = (161 << 16) | 16;
  const NAMES = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);

  const serial = (player) => player.getTeleportSerial?.();
  /** Dead, teleporting from the cast on, or being carried by a forced movement that has not landed. */
  const leaving = (player) => taken(player) || player.getForceMovement?.() != null;

  /** The talk of a dialogue event, noted with the teleports so far as its first event comes. Its lines name the page for its hooks. */
  function talkOf({ player, playing, startedOn }) {
    const talk = talks.get(playing ?? startedOn) ?? talks.get(startedOn) ?? { serial: serial(player), ours: false };
    if (playing) talk.ours = playing.page === PAGE || ownPages.includes(playing.page);
    if (talk.ours && !talks.has(playing ?? startedOn)) latest.set(player, talk);
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    return talk;
  }

  const lost = (player, talk) => talk.over === true || leaving(player) || talk.serial !== serial(player);

  /** Whether a chatbox that is not the talk's is up. */
  function displaced(player, talk) {
    const sender = player.getPacketSender();
    return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner;
  }

  /**
   * Ends the talk for good and closes its own chatbox, and nothing that has come in its place. But a lone box of nobody's over the
   * talk's is what the player just `continued`, and that closes it (as DialogueManager.closeUnownedBox does).
   */
  function close(player, talk, continued = false) {
    const dialogues = player.getDialogueManager(), sender = player.getPacketSender();
    talk.over = true;
    if (talk.cancel) talk.cancel(); // NpcDialogues' own: none of the talk's steps runs after it
    else if (talk.owner !== undefined) {
      sender.closeChatboxFor(talk.owner);
      if (dialogues.getOwner() === talk.owner) dialogues.reset();
    }
    if (continued && displaced(player, talk) && sender.getChatboxOwner() === undefined) sender.closeInterface(sender.getChatboxGroupId());
  }

  /**
   * From the talk's first box on, a look at the player and the chat on every tick until the talk is gone. It is there before any
   * pause's own timer, so a pause displaced or left is over before it could go on.
   */
  function watch(player, talk) {
    if (talk.watched) return;
    const dialogues = player.getDialogueManager();
    talk.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (lost(player, talk) || displaced(player, talk)) close(player, talk);
        const on = dialogues.getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (!on || player.isRegistered?.() === false) this.stop();
      }
      stop() { talk.watched = false; super.stop(); }
    })());
  }

  /** Ends the talk at this event: after its `cancel` nothing follows; `end` is for one without it, still starting or in a stand-in. */
  function endAt(event) {
    const talk = talkOf(event);
    close(event.player, talk);
    event.handled = true;
    event.box = undefined;
    if (!talk.cancel) event.end = true;
  }

  /** Whether this event belongs to a talk of ours that has lost its player; it is ended there. */
  function over(event, name) {
    const { player } = event, talk = talkOf(event), isLine = name === "npc-dialogue:line";
    if (!talk.ours) return false;
    // Every event but a line's comes from inside the talk's own chain, or from a menu it has shown.
    if (!isLine) talk.owner ??= player.getDialogueManager().getOwner();
    if (!lost(player, talk)) return false;
    if (isLine) event.skip = true;
    else endAt(event);
    return true;
  }

  /** A line comes a few lines early, so its own check waits until it shows; the others are answered on the spot. */
  function hold(event, name) {
    const { player, before, after } = event;
    if (!player) return;
    const ended = over(event, name), talk = talkOf(event), isLine = name === "npc-dialogue:line";
    if (!talk.ours || ended) return;
    const checked = (then, continued = false) => () => {
      talk.owner ??= player.getDialogueManager().getOwner();
      if (lost(player, talk) || displaced(player, talk)) return close(player, talk, continued);
      watch(player, talk);
      return then?.();
    };
    if (isLine) event.before = checked(before);
    else if (name === "npc-dialogue:menu" || name === "npc-dialogue:action") watch(player, talk); // may be its first box
    if (isLine || event.kind === "message") event.after = checked(after, true);
  }

  return {
    /** The quest's way to a dialogue event: silent for a talk that has lost its player. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        if (!event.player || !over(event, name)) handler(event);
      });
    },
    /** Registered once, after the quest's own listeners: the same check on what shows next and what follows each continue. */
    holdAll() {
      for (const name of NAMES) api.onCustomEvent(name, (event) => hold(event, name));
      api.onCustomEvent("interface:opened", ({ player, targetUid, type }) => {
        const talk = latest.get(player);
        if (talk && targetUid === MAIN_MODAL_TARGET && (type === 0 || type === 3)) close(player, talk);
      });
    },
    /** Ends the talk at one of its message boxes, which then does not show. */
    endAt,
    /** Plays a transcript with an owner, and keeps its `cancel`. Without NpcDialogues (a test of the quest alone) it has none. */
    play(player, npcId, page, variant, select, npc = null) {
      latest.delete(player);
      const request = { player, npc, npcId, variant: { page, variant }, select, exact: true, handled: false };
      api.emitCustomEvent("npc-dialogue:start", request);
      if (!request.handled) return startTranscript(api, player, npcId, page, variant, select, npc, { scoped: true });
      const talk = latest.get(player);
      if (talk) talk.cancel = request.cancel;
      if (talk?.over) request.cancel();
      return true;
    },
    /**
     * Runs `then` in `ticks` ticks for a player still on their tile, alive and going nowhere, with nothing opened since; `always`
     * runs first either way, if they are still in the world. What was opened meanwhile is left as it is.
     */
    later(player, ticks, then, always) {
      const from = player.getLocation().clone(), at = serial(player);
      const sender = player.getPacketSender(), opens = sender.getInterruptibleInterfaceOpens();
      TaskManager.submit(new CountdownTask(player, ticks, () => {
        always?.();
        if (player.isRegistered?.() === false || leaving(player) || serial(player) !== at || !from.equals(player.getLocation())) return;
        if (sender.hasModalInterface() !== true && sender.getInterruptibleInterfaceOpens() === opens) then();
      }));
    },
  };
};
