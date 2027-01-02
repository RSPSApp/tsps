/**
 * The Giant Dwarf's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`, a forced move
 * from its start on), teleporting or dead. The line, box or menu still open then goes on to nothing: no line, no stage, no
 * item. A walk closes the chat by itself. Ours: no public recording continues such a line.
 *
 * Each talk is played with an owner, which its boxes and menus carry: a chatbox up in its place that isn't its own ends the
 * talk and is left as it is. So does a window opened over it: a main modal, a creation menu, or a prompt.
 */

const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);
const NATIVE_LINES = new Set([231, 217, 229, 193]);
const EVENTS = ["line", "menu", "choice", "hook", "action"].map((name) => `npc-dialogue:${name}`);

function dispatchIfActive(ours, ended, handler, event) {
  if (ours(event) && ended(event)) return;
  handler(event);
}

function createTalks(api, page, scenes) {
  function staying(player) {
    const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
    const forced = player.getForceMovementGeneration?.();
    return () => !scenes.interrupted(player, { hold: false }) && player.getTeleportSerial?.() === serial
      && player.getTeleportStarts?.() === starts && player.getForceMovementGeneration?.() === forced;
  }

  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;
  /** The `playing` a talk's events share, and the `startedOn` its hooks have -> { here, page, owner, cancel, opens, menuOpens }. */
  const talks = new WeakMap();
  /** Player -> the talk being opened for them, until its owner is known. */
  const opening = new WeakMap();
  /** Player -> the talk of the quest they are in. */
  const latest = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  // Queued input can outlive both the talk and its owner, even after a Play redraw.
  /** Each line or box of a talk -> the owner of that talk. */
  const mounts = new WeakMap();
  function remember(mount, owner) {
    if (NATIVE_LINES.has(mount?.groupId)) mounts.set(mount, owner);
  }

  /**
   * A second Continue clicked before the next line came up counts when that line is the same kind of box of the same talk, as
   * live counts it (rsprox.net 4283 t1414-t1415, 806 t57-t59). A widget_action is no Continue: it would close the talk.
   */
  function countsFor(sender, { packet, clickedMount: clicked }, current) {
    const owner = mounts.get(clicked);
    return clicked === current || (packet.type === "dialogue_continue" && owner != null && owner === sender.getChatboxOwner() && clicked.groupId === current?.groupId);
  }

  function gameframeReady({ player }) {
    const sender = player.getPacketSender();
    if (owners.has(sender.getChatboxOwner())) remember(sender.getSubInterfaceAt(CHAT_MODAL), sender.getChatboxOwner());
  }

  /** The talk of a dialogue event, noted as its first event comes. */
  function talkOf({ player, playing, startedOn }) {
    const known = talks.get(playing) ?? talks.get(startedOn) ?? opening.get(player), talk = known ?? { here: staying(player), owner: null };
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    talk.page ??= playing?.page;
    if (!known && talk.page === page) follow(player, talk);
    return talk;
  }

  /** Whether the chatbox last opened is still there. A creation menu takes its place without a word to the sender. */
  const mounted = (sender) => sender.getSubInterfaceAt(CHAT_MODAL)?.groupId === sender.getChatboxGroupId();
  const boxUp = (player, talk) => player.getPacketSender().getChatboxGroupId() >= 0
    && player.getPacketSender().getChatboxOwner() === talk.owner;

  /** Whether the talk may not go on. */
  const over = (player, talk) => talk.closed || !talk.here() || covered(player, talk);

  /** Whether another interface has covered this playback. */
  function covered(player, talk) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    if (talk.owner === null && chatbox >= 0) talk.owner = sender.getChatboxOwner();
    return (chatbox >= 0 && sender.getChatboxOwner() !== talk.owner) || player.getInterfaceId?.() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type))
      || (talk.menuOpens != null && sender.getInterruptibleInterfaceOpens() > talk.menuOpens);
  }

  /** Ends the talk's own dialogue and chatbox, and nothing that has come in their place. */
  function close(player, talk) {
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    talk.closed = true;
    if (latest.get(player) === talk) latest.delete(player);
    if (boxUp(player, talk) && !mounted(sender)) {
      // A creation menu is where the box was: drop the dialogue and its choice without closing the menu.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return;
    }
    if (talk.cancel) return void talk.cancel();
  }

  function ended(event) {
    if (!over(event.player, talkOf(event))) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  const ours = (event) => !!event.player && talkOf(event).page === page;

  /** The last word on each event: what follows its Continue is checked again as the player continues. */
  function hold(name, event) {
    if (!ours(event)) return;
    const { player } = event, talk = talkOf(event), isLine = name === "npc-dialogue:line";
    if (!isLine && ended(event)) return void close(player, talk);
    if (name === "npc-dialogue:action" && (event.end || event.step?.type === "end") && talk.cancel) {
      event.handled = true;
      event.end = false; // let the cancelled playback return without global interface removal
      return void close(player, talk);
    }
    if (name === "npc-dialogue:menu") talk.menuOpens = player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
    if (name === "npc-dialogue:choice") talk.menuOpens = null;
    const checked = (then) => () => (over(player, talk) ? close(player, talk) : then?.());
    // A line is built a few lines before it shows, so it is looked at again there.
    if (isLine) event.before = checked(event.before);
    if (isLine || event.kind === "message") {
      event.after = checked(event.after);
      const previous = event.onPresented;
      event.onPresented = (mount) => {
        remember(mount, player.getPacketSender().getChatboxOwner());
        previous?.(mount);
      };
    }
  }

  /**
   * A look at the talk on every tick until it is done, for what comes over it without a word. One whose player was moved
   * keeps its box until it is answered, as any talk does.
   */
  function watch(player, talk) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const manager = player.getDialogueManager(), over = covered(player, talk);
        const on = (manager.isActive() && manager.getOwner() === talk.owner) || boxUp(player, talk);
        if (on && latest.get(player) === talk && !talk.closed && talk.here() && !over) return;
        if (on && mounted(player.getPacketSender())) close(player, talk);
        if (latest.get(player) === talk) latest.delete(player);
        this.stop();
      }
    })());
  }

  /** The talk the player is in from now on. */
  function follow(player, talk) {
    talk.opens = player.getPacketSender().getInterruptibleInterfaceOpens();
    latest.set(player, talk);
    watch(player, talk);
  }

  /** "interface:opened": a window over the talk ends it, on the spot, and stays. */
  function windowOpened({ player, type }) {
    const talk = latest.get(player);
    if (talk && MODAL_TYPES.has(type)) close(player, talk);
  }

  /** "player:input": an answer to the talk's own box or menu once the talk is over goes to nothing. */
  function answered(input) {
    const { player, packet } = input;
    if (!player || !packet) return;
    const talk = latest.get(player), sender = player.getPacketSender();
    if (packet.type === "dialogue_amount" || packet.type === "dialogue_input") {
      if (talk && sender.getInterruptibleInterfaceOpens() > talk.opens) close(player, talk);
      return;
    }
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    // MultiChatboxPrompt owns option clicks, including queued answers to a retired menu.
    if (!NATIVE_LINES.has(group)
        || (packet.type !== "dialogue_continue" && packet.type !== "widget_action")) return;
    const current = sender.getSubInterfaceAt(CHAT_MODAL);
    if (mounts.has(input.clickedMount) && !countsFor(sender, input, current)) {
      input.handled = true;
      return;
    }
    if (group !== sender.getChatboxGroupId()) return;
    if (talk && boxUp(player, talk) && input.clickedMount !== undefined && !countsFor(sender, input, current)) {
      input.handled = true;
      return;
    }
    if (owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      input.handled = true;
      return;
    }
    if (!talk || !boxUp(player, talk) || !over(player, talk)) return;
    input.handled = true;
    close(player, talk);
  }

  /** Starts a talk as "npc-dialogue:start" takes it, with an owner of its own. Whether it plays. */
  function start(request) {
    const { player, select } = request, talk = { here: staying(player) };
    // The transcript's own end would close every window the player has open.
    const finish = { type: "play", play: () => { close(player, talk); return []; } };
    opening.set(player, talk);
    request.handled = false;
    request.select = (steps) => {
      const chosen = select ? select(steps) : steps;
      return Array.isArray(chosen) && chosen.length ? [...chosen, finish] : chosen;
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    opening.delete(player);
    if (!request.handled) return false;
    talk.cancel = request.cancel;
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    // Another quest's talk (Between a Rock...'s with Hugi) is that quest's to guard.
    if (talk.owner == null || (talk.page ?? page) !== page) return true;
    owners.add(talk.owner);
    follow(player, talk);
    return true;
  }

  return {
    start,
    /** Plays one variant of the page, or `select`'s steps of it. */
    play: (player, npcId, variant, select = null, npc = null) =>
      start({ player, npc, npcId, variant: { page, variant }, exact: true, select }),
    /** A check for later: whether the event's talk may still go on. */
    going(event) {
      const talk = talkOf(event);
      return () => !over(event.player, talk);
    },
    /** The quest has moved the player as part of the event's talk, which goes on where they are now. */
    carried(event) {
      talkOf(event).here = staying(event.player);
    },
    /** Ends the quest's talk the player is in. */
    end(player) {
      const talk = latest.get(player);
      if (talk) close(player, talk);
    },
    /** The quest's way to a dialogue event: silent for a talk that is over. */
    listen(name, handler) {
      api.onCustomEvent(name, dispatchIfActive.bind(null, ours, ended, handler));
    },
    /** Registered after the quest's own listeners. */
    holdAll() {
      for (const name of EVENTS) api.onCustomEvent(name, hold.bind(null, name));
      api.onCustomEvent("interface:opened", windowOpened);
      api.onCustomEvent("gameframe:ready", gameframeReady);
      api.onCustomEvent("player:input", answered);
    },
  };
}

module.exports = { createTalks };
