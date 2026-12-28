"use strict";

/**
 * Making History's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`, a forced move from
 * its start on), teleporting, dead or gone. The line, box, menu or pause still open then goes on to nothing: no line, no
 * progress, no item. A walk closes the chat by itself. Ours: no public recording continues such a line.
 *
 * The quest plays its talks itself (`play`), so each has an owner, which its boxes and menus carry: a chatbox up in its place
 * that isn't its own ends the talk and is left as it is. So does a window opened over it: the bank or another main modal, a
 * creation menu, or a prompt for an amount or a name.
 */
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
const CREATION_MENU = 270; // skillmulti
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);
const EVENTS = ["line", "menu", "choice", "hook", "action"].map((name) => `npc-dialogue:${name}`);

/** `onEnd(player)` runs once for each talk, however it ends. */
module.exports = function createTalks(api, { onEnd }) {
  /** The tile a talk started on, one object for all its events -> the talk: { player, serial, prompts, owner, cancel, over }. */
  const talks = new WeakMap();
  /** Player -> the talk `play` is opening for them, until its owner is known. */
  const opening = new WeakMap();
  /** Player -> the talk `play` opened for them last. */
  const latest = new WeakMap();

  /** The quest's talk a dialogue event belongs to; none for a talk something else plays. */
  function talkOf({ player, startedOn }) {
    if (!player || !startedOn) return undefined;
    if (!talks.has(startedOn) && opening.has(player)) talks.set(startedOn, opening.get(player));
    return talks.get(startedOn);
  }

  const leaving = (player) => player.isRegistered?.() === false || player.isDyingReturn?.() === true || player.getHitpoints?.() <= 0
    || player.isTeleportingReturn?.() === true || player.getForceMovement?.() != null;

  /** Whether another chatbox than the talk's is up. */
  function displaced({ player, owner }) {
    const sender = player.getPacketSender();
    return owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner;
  }

  /** The answers an amount or a name prompt is waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];

  /** Whether a prompt has opened since the talk began. */
  const prompted = ({ player, prompts }) => promptsOf(player).some((action, n) => action !== null && action !== prompts[n]);

  function covered({ player }) {
    const sender = player.getPacketSender();
    return player.getInterfaceId() > 0 || sender.getOpenSubInterfaces().some(({ groupId, type }) =>
      groupId !== sender.getChatboxGroupId() && MODAL_TYPES.has(type));
  }

  const lost = (talk) => talk.over || leaving(talk.player) || talk.serial !== talk.player.getTeleportSerial?.() || displaced(talk) || prompted(talk) || covered(talk);

  /** Whether the talk's own box or menu is what the chatbox has up. */
  const boxUp = ({ player, owner }) => player.getPacketSender().getChatboxGroupId() >= 0 && player.getPacketSender().getChatboxOwner() === owner;

  /**
   * Ends the talk's own dialogue and chatbox, and nothing that has come in their place. The playback's `cancel` does both, and
   * stops it for good: after a last box it would otherwise go on to its end, which closes whatever is up by then.
   */
  function end(talk) {
    if (talk.over) return;
    talk.over = true;
    const { player, owner } = talk;
    const sender = player.getPacketSender();
    if (boxUp(talk) && sender.getSubInterfaceAt(CHAT_MODAL)?.groupId === CREATION_MENU) {
      // The make menu already occupies the mount. Retire our chain without closing that mount.
      const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core;
      const manager = player.getDialogueManager();
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
    } else talk.cancel?.();
    (talk.onEnd ?? onEnd)(player);
  }

  /** What follows a box, or comes with a line, is checked as it comes. */
  const checked = (talk, then) => () => (lost(talk) ? end(talk) : then?.());

  /** The last word on each event. A line is built a few lines before it shows, so it is looked at again there. */
  function hold(name, event) {
    const talk = talkOf(event);
    if (!talk) return;
    if (name === "npc-dialogue:line") {
      event.before = checked(talk, event.before);
      event.after = checked(talk, event.after);
      return;
    }
    if (event.kind === "message") event.after = checked(talk, event.after);
    if (!lost(talk) && !event.end && event.step?.type !== "end") return;
    end(talk);
    // Only menu callbacks interpret end as a return. Other steps would close all interfaces.
    // Let them resume the cancelled playback, skipping any message box they would present first.
    event.handled = true;
    event.end = name === "npc-dialogue:choice" || (name === "npc-dialogue:hook" && event.option !== undefined);
    if (event.kind === "message") event.steps = [{ type: "play", play: () => [] }];
  }

  /** A look at the talk on every tick until it is done, for what comes over it without a word: a prompt, a move, another's box. */
  function watch(talk) {
    const { Task, TaskManager } = api.core;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const on = talk.player.getDialogueManager().getOwner() === talk.owner || boxUp(talk);
        if (on && !lost(talk)) return;
        end(talk);
        this.stop();
      }
    })());
  }

  /** "interface:opened": a window over the talk ends it, on the spot, and stays. */
  function windowOpened({ player, type }) {
    const talk = latest.get(player);
    if (talk && !talk.over && MODAL_TYPES.has(type)) end(talk);
  }

  // A spell or tablet closes chat before it takes busy. Wait for the packet to finish.
  function boxClosed({ player, interfaceId }) {
    const talk = latest.get(player);
    if (talk?.onEnd && !talk.over && interfaceId === talk.box) player.getPacketSender().afterInterfaceRemoval(() => end(talk));
  }

  // Let the normal input handler answer the replacement box or prompt after retiring our chain.
  function answered(input) {
    const { player, packet } = input, talk = latest.get(player);
    if (!talk) return;
    const sender = player.getPacketSender();
    const own = packet?.type === "dialogue_continue" && boxUp(talk) && packet.widgetId >>> 16 === sender.getChatboxGroupId();
    if (own && sender.getSubInterfaceAt(CHAT_MODAL)?.groupId === CREATION_MENU) {
      input.handled = true;
      return;
    }
    // This option has no reply. Finish before MultiChatboxPrompt closes every interface on selection.
    if (own && packet.widgetId === api.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID
      && api.core.MultiChatboxPrompt.getPending(player)?.options[packet.childIndex - 1] === "Talk about something else.") {
      input.handled = true;
      end(talk);
      return;
    }
    if (talk.over || !lost(talk)) return;
    if (own) input.handled = true;
    end(talk);
  }

  return {
    /** A standalone item box shares the talk guard, with its own completion callback. */
    showBox(player, dialogue, onEnd) {
      const before = latest.get(player);
      if (before) end(before);
      const owner = Object.freeze({}), manager = player.getDialogueManager();
      const talk = { player, owner, onEnd, serial: player.getTeleportSerial(), prompts: promptsOf(player), over: false };
      talk.cancel = () => {
        player.getPacketSender().closeChatboxFor(owner);
        if (manager.getOwner() === owner) manager.reset();
      };
      const finish = new api.core.ActionDialogue(1, { execute: () => end(talk) });
      manager.startDialogues(new api.core.DialogueChainBuilder().add(dialogue).add(finish), owner);
      talk.box = player.getPacketSender().getChatboxGroupId();
      latest.set(player, talk);
      watch(talk);
      return () => end(talk);
    },
    /** Plays a transcript with an owner of its own, by NpcDialogues' named playback. `variant`: { page, variant }. */
    play(player, npcId, variant, { select, npc = null, clicked } = {}) {
      if (leaving(player)) return false;
      const before = latest.get(player);
      if (before) end(before);
      const talk = { player, clicked, serial: player.getTeleportSerial?.(), prompts: promptsOf(player), over: false };
      opening.set(player, talk);
      const finish = { type: "play", play: () => { end(talk); return []; } };
      const request = { player, npc, npcId, variant, exact: true, handled: false,
        select: (steps) => [...(select ? select(steps) : steps), finish] };
      api.emitCustomEvent("npc-dialogue:start", request);
      opening.delete(player);
      if (!request.handled) return false;
      talk.cancel = request.cancel;
      talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner() ?? undefined;
      latest.set(player, talk);
      watch(talk);
      return true;
    },
    /** The quest's way to a dialogue event: silent for a talk that is lost. */
    listen(name, handler) {
      api.onCustomEvent(name, (event) => {
        const talk = talkOf(event);
        if (!talk || !lost(talk)) handler(event);
      });
    },
    clicked: (event) => talkOf(event)?.clicked,
    /** Whether the event belongs to a talk this quest plays. */
    ours: (event) => talkOf(event) !== undefined,
    /** Registered once, after the quest's own listeners. */
    holdAll() {
      for (const name of EVENTS) api.onCustomEvent(name, hold.bind(null, name));
      api.onCustomEvent("interface:opened", windowOpened);
      api.onCustomEvent("interface:closed", boxClosed);
      api.onCustomEvent("player:input", answered);
    },
  };
};
