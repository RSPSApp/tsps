/**
 * In Aid of the Myreque: every talk, menu and box of the quest ends when the player is taken out of it (a teleport, a
 * death, a forced move or any other move) or when something else takes its place: another box, a window (the bank, a
 * creation menu, any modal) or a prompt for an amount or a name. What was still on screen then goes on to nothing. A walk
 * closes the chat by itself. The talks are told by where the player is, never by the NPC, which may have gone meanwhile
 * (Veliaf, Gadderanks, Ivan). Ours: no public recording continues such a line.
 *
 * Each has an owner, which its boxes carry, so ending it closes its own box and leaves alone what came in its place.
 */
const { taken } = require("../../world/Landing");

const MAIN_MODAL = (161 << 16) | 16; // toplevel_osrs_stretch:mainmodal
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
const CREATION_MENU = 270; // skillmulti
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);

const serialOf = (player) => player.getTeleportSerial?.();
/** Out of the world, dead, teleporting or carried off by a forced move. */
const gone = (player) => player.isRegistered?.() === false || taken(player) || player.getForceMovement?.() != null;

/** Called as a step starts: returns the check for its end, whether the player is still in the world, alive and unmoved but for their own feet. */
function staying(player) {
  const serial = serialOf(player);
  return () => !gone(player) && serialOf(player) === serial;
}

/** The same for work done on one tile: also whether they are still on it. */
function onSpot(player) {
  const still = staying(player), from = player.getLocation().clone();
  return () => still() && from.equals(player.getLocation());
}

/** The same for a step that is a forced move of its own: only that move may be under way. */
function crossing(player) {
  const serial = serialOf(player);
  return () => player.isRegistered?.() !== false && !taken(player) && serialOf(player) === serial;
}

/** The windows and prompts a player has open besides the chatbox. */
function windowsOf(player) {
  const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId?.() ?? -1;
  const open = (sender.getOpenSubInterfaces?.() ?? []).filter(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type)).map(({ groupId }) => groupId);
  const main = player.getInterfaceId?.() ?? -1;
  if (main > 0) open.push(main);
  return [...open, player.getEnteredAmountAction?.(), player.getEnteredSyntaxAction?.()].filter((entry) => entry != null);
}

/** Whether a window or a prompt has opened since `before` was noted. */
const covered = (player, before) => windowsOf(player).some((entry) => !before.includes(entry));

/** Whether a chatbox or a chain that is not `owner`'s has the chat. */
function displaced(player, owner) {
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  if (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner) return true;
  return manager.isActive() && manager.getOwner() !== owner;
}

/** A creation menu replaces the mount while the sender still remembers the old chatbox. */
function replacedByMenu(sender, owner) {
  return sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHAT_MODAL)?.groupId === CREATION_MENU;
}

/** `pages`: the transcripts that are this quest's alone. A talk of theirs that something else began is only told by the player's moves. */
function createTalkGuard(api, pages) {
  const { Task, TaskManager, ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core;
  const displacedOwners = new WeakSet();

  /** Drop the old dialogue and pending choice without closing a creation menu on the same mount. */
  function closeOwn(player, owner, cancel) {
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    if (replacedByMenu(sender, owner)) {
      displacedOwners.add(owner);
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
      return;
    }
    if (cancel) return cancel();
    sender.closeChatboxFor(owner);
    if (manager.getOwner() === owner) manager.reset();
  }

  /** What a talk's events share (`playing`, or `startedOn` for a hook) -> the talk. */
  const talks = new WeakMap();
  /** Player -> the talk being started right now: its first event names it. */
  const opening = new WeakMap();
  /** Player -> the talk, box or menu begun last. */
  const latest = new WeakMap();

  const begin = (player) => ({ player, still: staying(player), before: windowsOf(player), owner: undefined, cancel: null, over: false });

  function talkOf({ player, playing, startedOn }) {
    if (!player) return null;
    let talk = talks.get(playing) ?? talks.get(startedOn) ?? opening.get(player);
    if (!talk && pages.has(playing?.page)) talk = begin(player);
    if (talk) for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    return talk ?? null;
  }

  const over = (talk) => talk.over || !talk.still()
    || (talk.owner !== undefined && (displaced(talk.player, talk.owner) || covered(talk.player, talk.before)));

  /** Whether the talk still has the chat: its box, its menu or its chain. */
  function up({ player, owner }) {
    const sender = player.getPacketSender();
    return player.getDialogueManager().getOwner() === owner || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === owner);
  }

  /** Ends a talk, whatever is still on screen of it with it. */
  function end(talk) {
    if (talk.over) return;
    talk.over = true;
    const { player, owner, cancel } = talk;
    if (owner !== undefined) closeOwn(player, owner, cancel);
    else if (cancel) cancel();
    else if (player.getDialogueManager().getOwner() === undefined) {
      player.getDialogueManager().reset();
      const sender = player.getPacketSender();
      if (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === undefined) sender.closeInterface(sender.getChatboxGroupId());
    }
  }

  /** A look at the talk on every tick until it is done, for what comes over it without a word: a prompt, a move, another box. */
  function watch(talk) {
    latest.set(talk.player, talk);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (!talk.over && up(talk) && !over(talk)) return;
        end(talk);
        this.stop();
      }
    })());
  }

  /** A box or menu of the quest's own: `present(talk)` shows it under the talk's owner. */
  function own(player, present) {
    const talk = begin(player);
    talk.owner = {};
    present(talk);
    watch(talk);
    return talk;
  }

  /** Plays a transcript, by NpcDialogues' named playback. */
  function play(player, npcId, page, variant, select, npc) {
    if (gone(player)) return true;
    const talk = begin(player), earlier = latest.get(player);
    // The transcript's default ending would also close windows that were already open.
    const finish = { type: "play", play: () => { end(talk); return []; } };
    const request = {
      player, npc, npcId, variant: variant ? { page, variant } : undefined, exact: Boolean(variant), handled: false,
      select: (steps) => [...(select ? select(steps) : steps), finish],
    };
    opening.set(player, talk);
    try { api.emitCustomEvent("npc-dialogue:start", request); } finally { opening.delete(player); }
    if (!request.handled) return false;
    talk.cancel = request.cancel;
    if (latest.get(player) !== earlier) return true; // its first step has begun another
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    if (talk.owner !== undefined) watch(talk);
    return true;
  }

  /** The scene's own move (out of Castle Drakan, into the store's copy): the talk goes on from there. */
  function carried(player) {
    const talk = latest.get(player);
    if (talk && !talk.over) talk.still = staying(player);
  }

  /** Ends the quest's talk, box or menu that the player has open. */
  function close(player) {
    const talk = latest.get(player);
    if (talk) end(talk);
  }

  /** What follows a box waits for the check. */
  const checked = (talk, then) => () => (over(talk) ? end(talk) : then?.());

  /** Last of the line handlers: whatever they set to follow the line's continue waits for the check. */
  function holdLine(event) {
    const talk = talkOf(event);
    if (!talk) return;
    // A line that follows a box the talk was left at is not shown.
    if (over(talk)) event.before = () => end(talk);
    event.after = checked(talk, event.after);
  }

  /** First of the choice, hook, action and condition handlers: true when the talk ends there. */
  function endsAt(event) {
    const talk = talkOf(event);
    if (!talk || !over(talk)) return false;
    event.handled = true;
    // A cancelled playback stops by itself; its `end` would close every window.
    if (!talk.cancel) event.end = true;
    end(talk);
    return true;
  }

  /** Last of the action handlers: a box's own `after` waits for the check too. */
  function holdBox(event) {
    const talk = event.box ? talkOf(event) : null;
    if (talk) event.after = checked(talk, event.after);
  }

  /** A long menu's "More..." and a branch's own menu ask here, without a choice. */
  function holdMenu(event) {
    const talk = talkOf(event);
    if (!talk || !over(talk)) return;
    event.handled = true;
    end(talk);
  }

  /** "interface:opened": a window over the talk ends it, on the spot, and stays. */
  function windowOpened({ player, type }) {
    const talk = latest.get(player);
    if (talk && !talk.over && MODAL_TYPES.has(type) && up(talk)) end(talk);
  }

  /**
   * "player:input": the answer to a box of a talk that is over goes to nothing (a menu's would close every window first), and
   * one to the box that has come in its place is that box's.
   */
  function answered(input) {
    const { player, packet } = input;
    const talk = latest.get(player);
    if ((!talk || talk.over) && packet?.type !== "dialogue_continue") return;
    const sender = player.getPacketSender(), owner = sender.getChatboxOwner();
    const continued = packet?.type === "dialogue_continue" && packet.widgetId >>> 16 === sender.getChatboxGroupId();
    if (continued && displacedOwners.has(owner) && replacedByMenu(sender, owner)) {
      input.handled = true;
      return;
    }
    if (packet?.type !== "dialogue_continue" && !sender.hasInputPrompt()) return;
    if (!talk || talk.over || !up(talk) || !over(talk)) return;
    if (continued && owner === talk.owner) input.handled = true;
    end(talk);
  }

  /** Once, after every other listener of the quest. */
  function holdAll() {
    api.onCustomEvent("npc-dialogue:line", holdLine);
    api.onCustomEvent("npc-dialogue:action", holdBox);
    api.onCustomEvent("npc-dialogue:menu", holdMenu);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("player:input", answered);
  }

  return { closeOwn, own, play, over, up, end, close, carried, endsAt, holdAll };
}

/** Closes the main window if it is `group`, and nothing else that is open. */
function closeWindow(player, group) {
  const sender = player.getPacketSender();
  if (player.getInterfaceId() !== group) return;
  player.setInterfaceId(-1);
  if (sender.getSubInterfaceAt(MAIN_MODAL)?.groupId === group) sender.closeSubInterface(MAIN_MODAL);
}

module.exports = { gone, staying, onSpot, crossing, windowsOf, covered, displaced, MODAL_TYPES, closeWindow, createTalkGuard };
