"use strict";

/**
 * Haunted Mine's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`, a forced move
 * from its start on), teleporting or dead. The line, box or menu still open then goes on to nothing: no line, no stage, no
 * item. A walk closes the chat by itself. Ours: no public recording continues such a line.
 *
 * The quest plays its talks itself (`play`), so each has an owner, which its boxes and menus carry: a chatbox up in its
 * place that isn't its own (a dialogue, a lone message or item box, a menu) ends the talk and is left as it is. So does a
 * window opened over it: the bank or another main modal, a creation menu, or a prompt for an amount or a name.
 */
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks({ api, pages }) {
  /** The `playing` a talk's events share, and the `startedOn` its hooks have instead -> { serial, page, owner, cancel, prompts }. */
  const talks = new WeakMap();
  /** Player -> the talk `play` is opening for them, until its owner is known. */
  const opening = new WeakMap();
  /** Player -> the talk `play` opened for them last. */
  const latest = new WeakMap();
  const owners = new WeakSet();
  const mounted = (sender) => sender.getSubInterfaceAt(CHAT_MODAL)?.groupId === sender.getChatboxGroupId();
  const NAMES = ["line", "menu", "choice", "hook", "action"].map((name) => `npc-dialogue:${name}`);

  /** The talk of a dialogue event, noted with the player's teleports so far as its first event comes: as it starts. */
  function talkOf({ player, playing, startedOn }) {
    const talk = talks.get(playing ?? startedOn) ?? opening.get(player) ?? { serial: player.getTeleportSerial?.() };
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    talk.page ??= playing?.page;
    return talk;
  }

  /** A hook event has no `playing`: its talk's earlier events have noted whose it is. */
  const ours = (event) => pages.has(event.playing?.page ?? talkOf(event).page);

  const leaving = (player) => player.isRegistered?.() === false || player.isDyingReturn?.() === true || player.getHitpoints?.() <= 0
    || player.isTeleportingReturn?.() === true || player.getForceMovement?.() != null;

  /** Whether another chatbox than the talk's is up. A talk this quest didn't open has no owner and can't tell. */
  function displaced(player, talk) {
    if (talk.owner == null) return false;
    const sender = player.getPacketSender();
    return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner;
  }

  /** The answers an amount or a name prompt is waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];

  /** Whether a prompt has opened since the talk began. */
  const prompted = (player, talk) => talk.prompts !== undefined && promptsOf(player).some((action, n) => action !== null && action !== talk.prompts[n]);

  const over = (player, talk) => leaving(player) || talk.serial !== player.getTeleportSerial?.() || displaced(player, talk)
    || prompted(player, talk) || player.getInterfaceId() > 0
    || player.getPacketSender().getOpenSubInterfaces().some(({ groupId, type }) =>
      groupId !== player.getPacketSender().getChatboxGroupId() && MODAL_TYPES.has(type))
    || (talk.menuOpens != null && player.getPacketSender().getInterruptibleInterfaceOpens() > talk.menuOpens);

  /** Whether the talk's own box or menu is what the chatbox has up. */
  const boxUp = (player, talk) => player.getPacketSender().getChatboxGroupId() >= 0 && player.getPacketSender().getChatboxOwner() === talk.owner;

  /**
   * Ends the talk's own dialogue and chatbox, and nothing that has come in their place. The playback's `cancel` does both, and
   * stops it for good: after a last box it would otherwise go on to its end, which closes whatever is up by then.
   */
  function close(player, talk) {
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    if (latest.get(player) === talk) latest.delete(player);
    if (boxUp(player, talk) && !mounted(sender)) {
      // A creation menu replaced the mount. Drop the old dialogue and choice without remounting the menu.
      const { DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return;
    }
    if (talk.cancel) return void talk.cancel();
    if (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() == null) sender.closeInterface(sender.getChatboxGroupId());
    if (manager.getOwner() == null) manager.reset();
  }

  /** Ends the event's talk there if its player has left it. */
  function ended(event) {
    const talk = talkOf(event);
    if (!over(event.player, talk)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  /** The last word on each event: what follows its Continue is checked again as the player continues. */
  function hold(name, event) {
    if (!event.player || !ours(event)) return;
    const { player } = event, talk = talkOf(event);
    if (ended(event) && name !== "npc-dialogue:line") return void close(player, talk);
    // An explicit end bypasses the finish step appended to the transcript.
    if (name === "npc-dialogue:action" && event.step?.type === "end") {
      event.handled = true;
      return void close(player, talk);
    }
    if (name === "npc-dialogue:menu") talk.menuOpens = player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
    if (name === "npc-dialogue:choice") talk.menuOpens = null;
    const checked = (then) => () => (over(player, talk) ? close(player, talk) : then?.());
    // A line is built a few lines before it shows, so it is looked at again there.
    if (name === "npc-dialogue:line") event.before = checked(event.before);
    if (name === "npc-dialogue:line" || event.kind === "message") event.after = checked(event.after);
  }

  /** A look at the talk on every tick until it is done, for what comes over it without a word: a prompt, a move, another's box. */
  function watch(player, talk) {
    const { Task, TaskManager } = api.core;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const on = player.getDialogueManager().getOwner() === talk.owner || boxUp(player, talk);
        if (on && latest.get(player) === talk && !over(player, talk)) return;
        if (latest.get(player) === talk) latest.delete(player);
        if (on && mounted(player.getPacketSender())) close(player, talk);
        this.stop();
        talk.done?.();
      }
    })());
  }

  /** "interface:opened": a window over the talk ends it, on the spot, and stays. */
  function windowOpened({ player, type }) {
    const talk = latest.get(player);
    if (talk && MODAL_TYPES.has(type)) close(player, talk);
  }

  /**
   * "player:input": an answer to the talk's own box or menu once the talk is over goes to nothing. A menu's answer would
   * otherwise close every window before the talk hears of it.
   */
  function answered(input) {
    const { player, packet } = input;
    const talk = latest.get(player), sender = player.getPacketSender();
    if (packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") {
      if (talk && sender.getInterruptibleInterfaceOpens() > talk.opens) close(player, talk);
      return;
    }
    if (packet?.type !== "dialogue_continue") return;
    if (packet.widgetId >>> 16 === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      input.handled = true;
      return;
    }
    if (!talk || !boxUp(player, talk) || packet.widgetId >>> 16 !== player.getPacketSender().getChatboxGroupId() || !over(player, talk)) return;
    input.handled = true;
    close(player, talk);
  }

  return {
    /** Plays a transcript with an owner of its own, by NpcDialogues' named playback. `done` runs once it is over, however it ended. */
    play(player, npcId, variant, select, npc = null, done = null) {
      const talk = { serial: player.getTeleportSerial?.(), prompts: promptsOf(player), done };
      opening.set(player, talk);
      const finish = { type: "play", play: () => { close(player, talk); return []; } };
      const request = { player, npc, npcId, variant, exact: true, handled: false,
        select: (steps) => [...(select ? select(steps) : steps), finish] };
      api.emitCustomEvent("npc-dialogue:start", request);
      opening.delete(player);
      if (!request.handled) return false;
      talk.cancel = request.cancel;
      talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
      talk.opens = player.getPacketSender().getInterruptibleInterfaceOpens();
      if (talk.owner) owners.add(talk.owner);
      latest.set(player, talk);
      watch(player, talk);
      return true;
    },
    /** The quest's way to a dialogue event: silent for a talk that is over. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        if (event.player) talkOf(event);
        if (event.player && ours(event) && ended(event)) return;
        handler(event);
      });
    },
    /** For a timed step: called as it starts, it returns the check that its player is alive and nothing has moved them since. */
    here(player) {
      const serial = player.getTeleportSerial?.();
      return () => !leaving(player) && player.getTeleportSerial?.() === serial;
    },
    /** Registered after the quest's own listeners. */
    holdAll() {
      for (const name of NAMES) api.onCustomEvent(name, hold.bind(null, name));
      api.onCustomEvent("interface:opened", windowOpened);
      api.onCustomEvent("player:input", answered);
    },
  };
};
