/**
 * Wanted!'s talks end when the player is taken out of them: dead, teleporting, in a forced move or moved elsewhere. The line,
 * box or menu still open then goes on to nothing: no line, no stage, no item, no scene. Ours: no public recording continues one.
 *
 * Each talk is played with an owner (`play`), which its lines, boxes and menus carry. Any other chatbox up in its place, of
 * whatever kind, or a window opened over it (a bank, a creation menu, a prompt for an amount or a text), ends the talk and is
 * left as it is.
 */
const { taken } = require("../../world/Landing");

const PAGE = "Wanted!";
const MAIN_MODAL_TARGET = (161 << 16) | 16;
/** Where every chatbox is mounted, a creation menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks; an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);
const NAMES = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);

module.exports = function createTalks(api) {
  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;

  /** The `playing` a talk's events share, or the `startedOn` its hooks have instead -> { serial, ours, prompts, owner, cancel, watched, over }. */
  const talks = new WeakMap();
  /** The talk each player was last in, and the one `play` is opening for them. */
  const latest = new WeakMap(), opening = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  const serial = (player) => player.getTeleportSerial?.();
  /** Dead, gone, teleporting from the cast on, or being carried by a forced movement that has not landed. */
  const leaving = (player) => taken(player) || player.isRegistered?.() === false || player.getForceMovement?.() != null;

  /** The answers an amount or a text prompt is waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];

  /** Whether a window is up that was not when `prompts` were read: a main interface, a creation menu in the chatbox's place, or a prompt. */
  function covered(player, prompts) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || promptsOf(player).some((action, index) => action !== null && action !== prompts[index])
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** Whether the chatbox last opened is still there. A creation menu takes its place without a word to it. */
  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  /** Whether a chatbox that is not `owner`'s is up, or a window. */
  function foreign(player, owner, prompts) {
    const sender = player.getPacketSender();
    return (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner) || covered(player, prompts);
  }

  /** The talk of a dialogue event, noted with the teleports so far as its first event comes. Its lines name the page for its hooks. */
  function talkOf({ player, playing, startedOn }) {
    const talk = talks.get(playing ?? startedOn) ?? talks.get(startedOn) ?? opening.get(player)
      ?? { serial: serial(player), prompts: promptsOf(player), ours: false };
    if (playing?.page === PAGE) talk.ours = true;
    if (talk.ours && !talks.has(playing ?? startedOn)) latest.set(player, talk);
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    return talk;
  }

  const lost = (player, talk) => talk.over === true || leaving(player) || talk.serial !== serial(player);
  const displaced = (player, talk) => foreign(player, talk.owner, talk.prompts);
  /** Whether the chatbox last opened is the talk's. */
  const boxUp = (player, talk) => talk.owner !== undefined && player.getPacketSender().getChatboxGroupId() >= 0
    && player.getPacketSender().getChatboxOwner() === talk.owner;
  const alive = (player, talk) => talk.over !== true
    && (boxUp(player, talk) || (talk.owner !== undefined && player.getDialogueManager().getOwner() === talk.owner));

  /** Closes the chatbox and dialogue of `owner`, and nothing that has come in their place. */
  function closeOwn(player, owner) {
    const dialogues = player.getDialogueManager(), sender = player.getPacketSender();
    if (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === owner && !mounted(sender)) {
      // A creation menu is where the box was: closing the box would close that. A menu of ours is dropped by a dialogue that
      // takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
      return;
    }
    sender.closeChatboxFor(owner);
    if (dialogues.getOwner() === owner) dialogues.reset();
  }

  /**
   * Ends the talk for good and closes its own chatbox. A lone box of nobody's over the talk's is what the player just
   * `continued`, and that closes it (as DialogueManager.closeUnownedBox does).
   */
  function close(player, talk, continued = false) {
    const sender = player.getPacketSender(), ended = talk.over === true;
    talk.over = true;
    if (boxUp(player, talk) && !mounted(sender)) {
      if (!ended) closeOwn(player, talk.owner);
      return;
    }
    if (talk.cancel) talk.cancel(); // NpcDialogues' own: none of the talk's steps runs after it
    else if (talk.owner !== undefined) closeOwn(player, talk.owner);
    else player.getDialogueManager().reset();
    if (continued && displaced(player, talk) && sender.getChatboxOwner() === undefined) sender.closeInterface(sender.getChatboxGroupId());
  }

  /**
   * From the talk's first box on, a look at the player and the chat on every tick until the talk is gone. It is there before
   * any pause's own timer, so a pause displaced or left is over before it could go on.
   */
  function watch(player, talk) {
    if (talk.watched || talk.owner === undefined) return;
    owners.add(talk.owner);
    talk.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (talk.over !== true && (lost(player, talk) || displaced(player, talk))) close(player, talk);
        if (!alive(player, talk)) this.stop();
      }
      stop() { talk.watched = false; super.stop(); }
    })());
  }

  /** Whether this event belongs to a talk of the quest that has lost its player; it is ended there. */
  function over(event, name) {
    const { player } = event, talk = talkOf(event), isLine = name === "npc-dialogue:line";
    if (!talk.ours) return false;
    // Every event but a line's comes from inside the talk's own chain, or from a menu it has shown.
    if (!isLine) talk.owner ??= player.getDialogueManager().getOwner();
    if (!lost(player, talk)) return false;
    if (isLine) event.skip = true;
    else {
      close(player, talk);
      event.handled = true;
      event.end = true;
    }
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

  /** "interface:opened": a window opened over a talk ends it at once, and stays open itself. */
  function windowOpened({ player, targetUid, type }) {
    const talk = latest.get(player);
    if (!talk || !MODAL_TYPES.has(type) || !alive(player, talk)) return;
    if (targetUid === MAIN_MODAL_TARGET || displaced(player, talk) || !mounted(player.getPacketSender())) close(player, talk);
  }

  /**
   * "player:input": an answer to the talk's own box or menu once the talk is over goes to nothing. A menu's answer would
   * otherwise close every window before the talk hears of it, and a box's would close the creation menu in its place.
   */
  function answered(input) {
    const { player, packet } = input;
    const talk = latest.get(player);
    // The prompt handler clears its action before the next tick. Leave the answer to that handler.
    if (packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") {
      if (!talk || !alive(player, talk)) return;
      const index = packet.type === "dialogue_amount" ? 0 : 1;
      const action = promptsOf(player)[index];
      if (action !== null && action !== talk.prompts[index]) close(player, talk);
      return;
    }
    if (packet?.type !== "dialogue_continue") return;
    const sender = player.getPacketSender();
    if (packet.widgetId >>> 16 !== sender.getChatboxGroupId() || !owners.has(sender.getChatboxOwner())) return;
    const gone = !mounted(sender);
    if (talk && boxUp(player, talk) && (gone || lost(player, talk) || displaced(player, talk))) {
      input.handled = true;
      close(player, talk);
    } else if (gone) input.handled = true;
  }

  /** What the player is in the middle of, for something that shows ticks later: whether nothing has taken them, moved them or been opened since. */
  function waiting(player) {
    const from = serial(player), prompts = promptsOf(player);
    return () => !leaving(player) && serial(player) === from && player.getPacketSender().getChatboxGroupId() < 0 && !covered(player, prompts);
  }

  return {
    waiting,
    /** The quest's way to a dialogue event: silent for a talk that has lost its player. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        if (!event.player || !over(event, name)) handler(event);
      });
    },
    /** Registered once, after the quest's own listeners: the same check on what shows next and what follows each continue. */
    holdAll() {
      for (const name of NAMES) api.onCustomEvent(name, (event) => hold(event, name));
      api.onCustomEvent("interface:opened", windowOpened);
      api.onCustomEvent("player:input", answered);
    },
    /** Plays a variant of the quest's page, or of `page`, with an owner. False when there is none. */
    play(player, npcId, variant, { page = PAGE, select, npc = null } = {}) {
      const talk = { serial: serial(player), prompts: promptsOf(player), ours: true };
      const request = { player, npc, npcId, variant: { page, variant }, select, exact: true, handled: false };
      opening.set(player, talk);
      try { api.emitCustomEvent("npc-dialogue:start", request); } finally { opening.delete(player); }
      if (!request.handled) return false;
      latest.set(player, talk);
      talk.cancel = request.cancel;
      talk.owner ??= player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
      watch(player, talk);
      return true;
    },
  };
};
