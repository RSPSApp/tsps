"use strict";

/**
 * Family Crest's talks end when the player is taken out of them: moved elsewhere (a teleport, `moveTo`, a forced move
 * from its start on), teleporting or dead. The line, box or menu still open then goes on to nothing: no line, no stage, no
 * item. A walk closes the chat by itself. Ours: no public recording continues such a line.
 *
 * The quest plays its talks itself (`play`), so each has an owner, which its boxes and menus carry: a chatbox up in its
 * place that isn't its own (a dialogue, a lone message or item box, a menu) ends the talk and is left as it is. So does a
 * window opened over it: the bank or another main modal, a creation menu, or a prompt for an amount or a name.
 */
const MAIN_MODAL = (161 << 16) | 16; // toplevel_osrs_stretch:mainmodal
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
const CREATION_MENU = 270; // skillmulti
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks({ api, pages }) {
  /** The `playing` a talk's events share, and the `startedOn` its hooks have instead -> { serial, page, owner, cancel, prompts }. */
  const talks = new WeakMap();
  /** Player -> the talk `play` is opening for them, until its owner is known. */
  const opening = new WeakMap();
  /** Player -> the talk `play` opened for them last. */
  const latest = new WeakMap();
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
    || prompted(player, talk);

  /** Whether the talk's own box or menu is what the chatbox has up. */
  const boxUp = (player, talk) => player.getPacketSender().getChatboxGroupId() >= 0 && player.getPacketSender().getChatboxOwner() === talk.owner;

  /**
   * Ends the talk's own dialogue and chatbox, and nothing that has come in their place. The playback's `cancel` does both, and
   * stops it for good: after a last box it would otherwise go on to its end, which closes whatever is up by then.
   */
  function close(player, talk) {
    if (talk.cancel) return void talk.cancel();
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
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
        if (on && !over(player, talk)) return;
        if (on) close(player, talk);
        this.stop();
      }
    })());
  }

  /** "interface:opened": a window over the talk ends it, on the spot, and stays. */
  function windowOpened({ player, groupId, targetUid, type }) {
    const talk = latest.get(player);
    if (!talk || !MODAL_TYPES.has(type)) return;
    if (targetUid === MAIN_MODAL) return void close(player, talk);
    // Family Pest's own talk opens one of these with its box closed first; that one is the talk's.
    if (targetUid !== CHAT_MODAL || groupId !== CREATION_MENU || !boxUp(player, talk)) return;
    // It has been put where the talk's box was, which the sender still takes to be there: closing the box takes both away, so
    // the menu is sent again.
    const menu = player.getCreationMenu();
    close(player, talk);
    player.getPacketSender().sendCreationMenu(menu);
  }

  /**
   * "player:input": an answer to the talk's own box or menu once the talk is over goes to nothing. A menu's answer would
   * otherwise close every window before the talk hears of it.
   */
  function answered(input) {
    const { player, packet } = input;
    if (packet?.type !== "dialogue_continue") return;
    const talk = latest.get(player);
    if (!talk || !boxUp(player, talk) || packet.widgetId >>> 16 !== player.getPacketSender().getChatboxGroupId() || !over(player, talk)) return;
    input.handled = true;
    close(player, talk);
  }

  return {
    /** Plays a transcript with an owner of its own, by NpcDialogues' named playback. */
    play(player, npcId, variant, select, npc = null) {
      const talk = { serial: player.getTeleportSerial?.(), prompts: promptsOf(player) };
      opening.set(player, talk);
      const request = { player, npc, npcId, variant, select, exact: true, handled: false };
      api.emitCustomEvent("npc-dialogue:start", request);
      opening.delete(player);
      if (!request.handled) return false;
      talk.cancel = request.cancel;
      talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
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
    /** For a step the quest answers on another quest's page (Family Pest's "Gauntlets"): whether its player is still in the talk. */
    ended,
    /** Registered after the quest's own listeners. */
    holdAll() {
      for (const name of NAMES) api.onCustomEvent(name, hold.bind(null, name));
      api.onCustomEvent("interface:opened", windowOpened);
      api.onCustomEvent("player:input", answered);
    },
  };
};
