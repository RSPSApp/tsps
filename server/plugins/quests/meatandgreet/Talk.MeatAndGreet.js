/**
 * Meat and Greet's talks end when the player is taken out of them: dead, teleporting, in a forced move or moved elsewhere. The
 * line, box or menu still open then goes on to nothing: no line, no stage, no item. Ours: no public recording continues one.
 *
 * Each talk is played with an owner (`play`), which its lines, boxes and menus carry. Any other chatbox up in its place, of
 * whatever kind, or a window opened over it (a bank, a creation menu, a prompt for an amount or a text), ends the talk and is
 * left as it is. The number pad of the quest's own (`ask`) is over the same way.
 */
module.exports = function createTalks(api, PAGE) {
  const { ActionDialogue, CountdownTask, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  const { taken } = require("../../world/Landing");

  /**
   * A talk (the `playing` its events share, and the `startedOn` its hooks have instead) -> { serial, ours, prompts, owner, cancel,
   * watched, over, note }.
   */
  const talks = new WeakMap();
  /** The talk each player was last in. */
  const latest = new WeakMap();
  /** Every owner a talk has had, and the prompt the quest has open for each player. */
  const owners = new WeakSet(), asked = new WeakMap();
  const MAIN_MODAL_TARGET = (161 << 16) | 16;
  /** Where every chatbox is mounted, a creation menu (group 270) included. */
  const CHATBOX_TARGET = (162 << 16) | 568;
  /** A sub-interface of these types takes the player's clicks; an overlay is another type. */
  const MODAL_TYPES = new Set([0, 3]);
  const NAMES = ["line", "menu", "choice", "hook", "action", "condition"].map((name) => `npc-dialogue:${name}`);

  const serial = (player) => player.getTeleportSerial?.();
  /** Dead, teleporting from the cast on, or being carried by a forced movement that has not landed. */
  const leaving = (player) => taken(player) || player.getForceMovement?.() != null;

  /** The answers an amount or a text prompt is waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];

  /** Whether a window is up that was not when `prompts` were read: a main interface, a creation menu in the chatbox's place, or a prompt. */
  function covered(player, prompts = []) {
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
    const talk = talks.get(playing ?? startedOn) ?? talks.get(startedOn) ?? { serial: serial(player), prompts: promptsOf(player), ours: false };
    if (playing) talk.ours = playing.page === PAGE;
    if (talk.ours && !talks.has(playing ?? startedOn)) latest.set(player, talk);
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    return talk;
  }

  const lost = (player, talk) => talk.over === true || leaving(player) || talk.serial !== serial(player);

  /** Whether something else is up in the talk's place. */
  const displaced = (player, talk) => foreign(player, talk.owner, talk.prompts);
  /** Whether the chatbox last opened is the talk's. */
  const boxUp = (player, talk) => talk.owner !== undefined && player.getPacketSender().getChatboxGroupId() >= 0 && player.getPacketSender().getChatboxOwner() === talk.owner;
  /** Whether the talk is still going. */
  const alive = (player, talk) => talk.over !== true && (boxUp(player, talk) || (talk.owner !== undefined && player.getDialogueManager().getOwner() === talk.owner));

  /**
   * Ends the talk for good and closes its own chatbox, and nothing that has come in its place. But a lone box of nobody's over the
   * talk's is what the player just `continued`, and that closes it (as DialogueManager.closeUnownedBox does).
   */
  function close(player, talk, continued = false) {
    const dialogues = player.getDialogueManager(), sender = player.getPacketSender();
    const ended = talk.over === true;
    talk.over = true;
    if (boxUp(player, talk) && !mounted(sender)) {
      if (ended) return;
      // A creation menu is where the box was: closing the box would close that. A menu of the talk's is dropped by a dialogue
      // that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return;
    }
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
    owners.add(talk.owner);
    const dialogues = player.getDialogueManager();
    talk.watched = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (lost(player, talk) || displaced(player, talk)) close(player, talk);
        if (!alive(player, talk) || player.isRegistered?.() === false) this.stop();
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

  /** A window opened over a talk or the quest's prompt ends it at once, and stays open itself. */
  function windowOpened({ player, targetUid, type }) {
    if (!MODAL_TYPES.has(type)) return;
    const talk = latest.get(player), prompt = asked.get(player);
    if (prompt && !prompt.holds()) prompt.drop();
    if (talk && alive(player, talk) && (targetUid === MAIN_MODAL_TARGET || displaced(player, talk) || !mounted(player.getPacketSender()))) close(player, talk);
  }

  /**
   * An answer to the talk's own box or menu once the talk is over goes to nothing. A menu's answer would otherwise close every
   * window before the talk hears of it, and a box's would close the creation menu that has taken its place.
   */
  function answered(input) {
    const { player, packet } = input;
    if (packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") {
      // The network clears the replacement action after dispatch. Leave its answer unhandled.
      const talk = latest.get(player);
      if (talk && alive(player, talk)) {
        const index = packet.type === "dialogue_amount" ? 0 : 1;
        const action = promptsOf(player)[index];
        if (action !== null && action !== talk.prompts[index]) close(player, talk);
      }
      return;
    }
    if (packet?.type !== "dialogue_continue") return;
    const sender = player.getPacketSender(), talk = latest.get(player);
    if (packet.widgetId >>> 16 !== sender.getChatboxGroupId() || !owners.has(sender.getChatboxOwner())) return;
    const gone = !mounted(sender);
    if (talk && boxUp(player, talk) && (gone || lost(player, talk) || displaced(player, talk))) {
      input.handled = true;
      close(player, talk);
    } else if (gone) input.handled = true;
  }

  /**
   * Opens a number pad, a main interface of the quest's own, and tracks it until it is answered or anything takes its place or its
   * player: then its answer does nothing, and only what is its own is taken away.
   */
  function ask(player, groupId, open, answer) {
    asked.get(player)?.drop();
    open();
    const sender = player.getPacketSender(), at = serial(player), opens = sender.getInterruptibleInterfaceOpens();
    const mount = sender.getSubInterfaceAt(MAIN_MODAL_TARGET);
    const action = { execute(value) {
      const holds = prompt.holds();
      prompt.drop(holds);
      if (holds) answer(value);
    } };
    const prompt = {
      /** Its interface and its action are still what is up, nothing has opened since and the player is still there. */
      holds: () => asked.get(player) === prompt && player.isRegistered?.() !== false && !leaving(player) && serial(player) === at
        && player.getInterfaceId() === groupId && player.getEnteredAmountAction() === action && sender.getInterruptibleInterfaceOpens() === opens,
      drop(answering = false) {
        if (asked.get(player) !== prompt) return;
        asked.delete(player);
        if (player.getEnteredAmountAction() === action) player.setEnteredAmountAction(null);
        if (answering || player.getInterfaceId() !== groupId) return;
        // A direct sub-interface replacement can retire the keypad without updating the player's ID.
        const closed = sender.closeSubInterfaceMount(mount);
        if (closed || sender.getSubInterfaceAt(MAIN_MODAL_TARGET)?.groupId !== groupId) player.setInterfaceId(-1);
      },
    };
    asked.set(player, prompt);
    player.setEnteredAmountAction(action);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, prompt, false); }
      execute() {
        if (asked.get(player) === prompt && prompt.holds()) return;
        prompt.drop();
        this.stop();
      }
    })());
  }

  return {
    ask,
    leaving,
    foreign,
    mounted,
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
    /** Ends the talk at one of its steps, which then does not show. */
    endAt,
    /** What `play` was given to keep with the talk of this event. */
    noteOf: (event) => talkOf(event).note,
    /** Whether the talk `play` started last is still going. */
    on: (player) => { const talk = latest.get(player); return !talk || alive(player, talk); },
    /** Ends that talk, and nothing that is not its own. */
    drop(player) { const talk = latest.get(player); if (talk && alive(player, talk)) close(player, talk); },
    /**
     * Plays a transcript with an owner, and keeps its `cancel` and a `note` for the quest. Without NpcDialogues (a test of the quest
     * alone) it has no `cancel`.
     */
    play(player, npcId, page, variant, select, npc = null, note = undefined) {
      latest.delete(player);
      const request = { player, npc, npcId, variant: { page, variant }, select, exact: true, handled: false };
      api.emitCustomEvent("npc-dialogue:start", request);
      if (!request.handled) return startTranscript(api, player, npcId, page, variant, select, npc, { scoped: true });
      const talk = latest.get(player);
      if (talk) {
        Object.assign(talk, { cancel: request.cancel, note });
        talk.owner ??= player.getDialogueManager().getOwner();
        if (talk.owner) watch(player, talk);
      }
      if (talk?.over) request.cancel();
      return true;
    },
    /** Whether the player is still where and as they were at the call: alive, in the world and moved by nothing else. */
    staying(player) {
      const at = serial(player);
      return () => player.isRegistered?.() !== false && !leaving(player) && serial(player) === at;
    },
    /**
     * Runs `then` in `ticks` ticks for a player still on their tile, alive and going nowhere, with nothing opened since. What was
     * opened meanwhile is left as it is.
     */
    later(player, ticks, then) {
      const from = player.getLocation().clone(), at = serial(player);
      const sender = player.getPacketSender(), opens = sender.getInterruptibleInterfaceOpens();
      TaskManager.submit(new CountdownTask(player, ticks, () => {
        if (player.isRegistered?.() === false || leaving(player) || serial(player) !== at || !from.equals(player.getLocation())) return;
        if (!covered(player) && sender.getChatboxGroupId() < 0 && sender.getInterruptibleInterfaceOpens() === opens) then();
      }));
    },
  };
};
