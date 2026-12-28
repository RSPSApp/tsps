/**
 * What the quest starts with a player and goes on with later: a talk, a run of boxes, a tick's work, a held scene. Each is a
 * "hold": it goes on only while the player is still there for it and nothing else has come up in its place.
 *
 * It ends when the player is taken out of it (moved, teleporting, dead, or on a forced move that has yet to land), when a
 * chatbox that is not its own is up, whoever's and of whatever kind, and when a window opens over it: the bank or another
 * modal, a creation menu, or a prompt for an amount or a name. What is still open then goes on to nothing: no line, no stage, no
 * item. What has come in its place stays. A walk closes the chat by itself. Ours: no public recording continues such a line.
 */
const { onTheWay, taken } = require("../../world/Landing");

const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);

/** A forced move has the player as well: the landing, ticks later, is what counts as the move. */
const gone = (player) => taken(player) || player.getForceMovement?.() != null || player.isRegistered?.() === false;

/** Called as something begins: the check, later, that the player is still there for it. */
function staying(player) {
  const onWay = onTheWay(player);
  return () => onWay() && !gone(player);
}

const chatUp = (player) => (player.getPacketSender().getChatboxGroupId?.() ?? -1) >= 0;
/** Whether the chatbox up is `owner`'s. */
const ownBox = (player, owner) => chatUp(player) && player.getPacketSender().getChatboxOwner() === owner;

/** A modal can replace the mount without changing the sender's record of the old box. */
function covered(player, owner) {
  if (!ownBox(player, owner)) return false;
  const sender = player.getPacketSender(), mount = sender.getSubInterfaceAt(CHAT_MODAL);
  return mount !== undefined && mount.groupId !== sender.getChatboxGroupId();
}

/** Closes the chat of `owner`, and nothing that has come in its place. */
function closeOwn(player, owner) {
  const dialogues = player.getDialogueManager();
  if (!covered(player, owner)) player.getPacketSender().closeChatboxFor(owner);
  if (dialogues.getOwner() === owner) dialogues.reset();
}

/** The answers an amount prompt and a name prompt are waiting to give. */
const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];

/** Whether nothing is open that a scene could not start over. */
const free = (player) => !gone(player) && player.getPacketSender().hasModalInterface?.() !== true && promptsOf(player).every((action) => action === null);

function createHolds(api) {
  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;
  const displaced = new WeakMap();
  /** Player -> the holds they are in: a talk and a scene that belongs to it can be on together. */
  const held = new WeakMap();
  const holdsOf = (player) => [...(held.get(player) ?? [])];

  /** Whether the hold may not go on: over, its player gone, or something else up. */
  function lost(hold) {
    const { player, owner, prompts } = hold;
    return hold.over || !hold.here() || (chatUp(player) && !ownBox(player, owner))
      || promptsOf(player).some((action, n) => action !== null && action !== prompts[n]) || hold.keeps?.() === false;
  }

  /** The hold has run its course. */
  function finish(hold) {
    hold.over = true;
    held.get(hold.player)?.delete(hold);
  }

  /** The hold is broken off: `ended` tidies up after it. */
  function end(hold) {
    if (hold.over) return;
    finish(hold);
    hold.ended?.();
  }

  /**
   * `owner`: whose its own chatboxes are. `ended()`: when it is broken off. `keeps()`: a condition of its own. `live()`: false
   * once it is over by itself. It is looked at every tick, for what comes over it without a word.
   */
  function begin(player, { owner = {}, here = staying(player), ended = null, keeps = null, live = null } = {}) {
    const hold = { player, owner, here, ended, keeps, prompts: promptsOf(player), over: false };
    if (!held.has(player)) held.set(player, new Set());
    held.get(player).add(hold);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, hold, false); }
      execute() {
        if (!hold.over && live?.() === false) finish(hold);
        if (!hold.over && lost(hold)) end(hold);
        if (!hold.over) return;
        if (displaced.get(player) === hold) {
          if (player.isRegistered?.() !== false && covered(player, hold.owner)) return;
          displaced.delete(player);
          if (hold.cancel) hold.cancel();
          else closeOwn(player, hold.owner);
        }
        this.stop();
      }
    })());
    return hold;
  }

  /** "interface:opened": a window over a hold ends it on the spot, and stays. */
  function windowOpened({ player, type }) {
    if (!player || !MODAL_TYPES.has(type)) return;
    const holds = holdsOf(player);
    const hidden = holds.find(({ owner }) => covered(player, owner));
    if (hidden) {
      // Drop the old line or pending menu without closing the new mount. Its watch closes the old box once uncovered.
      displaced.set(player, hidden);
      const manager = player.getDialogueManager();
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), hidden.owner);
    }
    holds.forEach(end);
  }

  /** A prompt can open and be answered between ticks. Only a stale Continue of our own is swallowed. */
  function answered(input) {
    const { player, packet } = input;
    if (!player) return;
    const over = holdsOf(player).filter(lost), hidden = displaced.get(player);
    if (packet?.type === "dialogue_continue" && (hidden || over.length)
      && packet.widgetId >>> 16 === player.getPacketSender().getChatboxGroupId()
      && (hidden && ownBox(player, hidden.owner) || over.some(({ owner }) => ownBox(player, owner)))) input.handled = true;
    over.forEach(end);
  }

  api.onCustomEvent("interface:opened", windowOpened);
  api.onCustomEvent("player:input", answered);
  return { begin, finish, end, lost };
}

/** The talks of `page`, each a hold. They are played through "npc-dialogue:start", whose `cancel` stops one for good. */
function createTalks(api, page, holds) {
  const { startTranscript } = require("../QuestRuntime");
  /** A talk's `playing` and `startedOn`, one object each for all its events -> { player, page, here, hold, cancel, over }. */
  const talks = new WeakMap();
  /** Player -> the talk being started for them. */
  const opening = new WeakMap();
  /** Player -> the talk of the page they had last. */
  const latest = new WeakMap();

  const newTalk = (player) => ({ player, page: undefined, here: staying(player), hold: null, cancel: null, over: false });

  /** The talk of an event, noted as its first event comes. A hook's event names no page: its talk's earlier ones did. */
  function talkOf({ player, playing, startedOn }) {
    const talk = talks.get(playing) ?? talks.get(startedOn) ?? opening.get(player) ?? newTalk(player);
    talk.page = playing?.page ?? talk.page;
    for (const key of [playing, startedOn]) if (key) talks.set(key, talk);
    if (talk.page === page) latest.set(player, talk);
    return talk;
  }

  const lost = (talk) => talk.over || (talk.hold ? holds.lost(talk.hold) : !talk.here());

  /**
   * Ends the talk and closes its own box. Without `cancel` the shared talk would go on after a last box, to an end that closes
   * whatever is up by then; a talk this quest did not start (one of a test's own) has none.
   */
  function close(talk) {
    talk.over = true;
    if (talk.hold) holds.finish(talk.hold);
    if (talk.cancel && talk.hold && covered(talk.player, talk.hold.owner)) talk.hold.cancel = talk.cancel;
    else if (talk.cancel) talk.cancel();
    else closeOwn(talk.player, talk.player.getDialogueManager().getOwner());
  }

  /** From its first box on the talk is a hold, by the owner its playback gave it. */
  function attach(talk) {
    const { player } = talk, dialogues = player.getDialogueManager(), owner = dialogues.getOwner();
    if (talk.hold || talk.over || owner === undefined) return;
    talk.hold = holds.begin(player, { owner, here: talk.here, ended: () => close(talk), live: () => dialogues.getOwner() === owner || ownBox(player, owner) });
  }

  /** Ends the talk at one of its events. After its `cancel` nothing follows; `end` is for a talk without one. */
  function endAt(event) {
    const talk = talkOf(event);
    close(talk);
    event.handled = true;
    if (!talk.cancel) event.end = true;
  }

  /** Whether the event is of a talk of the page that may not go on: it ends there. */
  function over(event) {
    if (!event.player) return false;
    const talk = talkOf(event);
    if (talk.page !== page || !lost(talk)) return false;
    endAt(event);
    return true;
  }

  /** The same check on what follows each line and box. A line's event comes before the line shows, so its own check waits. */
  function hold(name, event) {
    if (!event.player) return;
    const talk = talkOf(event), isLine = name === "line";
    if (talk.page !== page) return;
    if (!isLine) attach(talk);
    if (!isLine && over(event)) return;
    const checked = (then) => () => {
      attach(talk);
      return lost(talk) ? close(talk) : then?.();
    };
    if (isLine) event.before = checked(event.before);
    if (isLine || event.kind === "message") event.after = checked(event.after);
  }

  /** Starts a talk as "npc-dialogue:start" takes it, with an owner of its own. Whether it plays. */
  function start(request) {
    const { player } = request, talk = newTalk(player);
    opening.set(player, talk);
    api.emitCustomEvent("npc-dialogue:start", request);
    opening.delete(player);
    if (!request.handled) return false;
    talk.cancel = request.cancel ?? null;
    if (talk.over) talk.cancel?.();
    else attach(talk);
    return true;
  }

  return {
    start,
    /** Plays one variant of the page. Without NpcDialogues (a test of the quest alone) it has no `cancel`. */
    play: (player, npcId, variant, npc = null) => start({ player, npc, npcId, variant: { page, variant }, exact: true, handled: false })
      || startTranscript(api, player, npcId, page, variant, null, npc, { scoped: true }),
    endAt,
    /** Ends the player's talk, from inside one of its own steps. */
    end(player) {
      const talk = latest.get(player);
      if (talk && !talk.over) close(talk);
    },
    /** A check for later: whether the event's talk may still go on. */
    going(event) {
      const talk = talkOf(event);
      return () => !lost(talk);
    },
    /** The units' way to a dialogue event: silent once the talk is over. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        if (!over(event)) handler(event);
      });
    },
    /** Registered once, after every unit's own listeners. */
    holdAll() {
      for (const name of ["line", "menu", "choice", "hook", "action", "condition"]) api.onCustomEvent(`npc-dialogue:${name}`, (event) => hold(name, event));
    },
  };
}

module.exports = { createHolds, createTalks, staying, gone, free, closeOwn };
