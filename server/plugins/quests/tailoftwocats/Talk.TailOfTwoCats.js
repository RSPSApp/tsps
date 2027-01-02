/**
 * A Tail of Two Cats: whose chatbox is up. Every talk of the quest (Unferth, Bob, Hild, Gertrude, Reldo, the Apothecary,
 * the cat and the house's objects) and its item boxes start with an owner of their own, which all their boxes and menus
 * carry. One is over when its player is taken out of it (dead, moved, teleporting, in a forced move or gone), when another
 * chatbox comes in its place, or when a window opens over it: a main interface, a make menu or a prompt for an amount or a
 * text. What is still open then goes on to nothing: no line, no stage, no item. Ours: no public recording cuts one short.
 *
 * It ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { gone } = require("../../world/ScopedTalks");
const { onNextLine } = require("../../world/NextLine");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

/** Whether a window is up over the chatbox: a main interface, a make menu in the chatbox's place, or a prompt. */
function covered(player) {
  const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
  return player.getInterfaceId() > 0 || sender.hasInputPrompt()
    || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
}

/** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

function createGuard(api) {
  const { Task, TaskManager, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  /**
   * Player -> { owner, serial, cancel, startedOn, opens }: whose chatboxes are the talk's own, the teleports so far as it
   * began, and the interfaces opened so far as its last box or menu came up.
   */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();
  const own = (owner) => owners.add(owner);
  const pending = new WeakMap();
  // Packets can outlive a talk. Keep its old mounts recognizable until the queue releases them.
  const mounts = new WeakSet();

  function ownedMount(sender) {
    const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    return mount && mount.groupId === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner()) ? mount : undefined;
  }

  // Count only our own new mount. Any extra open (even an already answered prompt) still interrupts.
  function rememberBox(player, talk = talks.get(player)) {
    const sender = player.getPacketSender();
    if (!talk?.owner || talk.ended || sender.getChatboxOwner() !== talk.owner) return;
    const mount = ownedMount(sender);
    if (!mount || mount === talk.mount) return;
    mounts.add(mount);
    talk.mount = mount;
    talk.opens++;
  }

  function checkReply(input) {
    const { player, packet, clickedMount } = input;
    const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
      : packet.type === "widget_action" ? packet.groupId : -1;
    // MultiChatboxPrompt checks the clicked mount for its own options.
    if (group < 0 || group === 219) return;
    const sender = player.getPacketSender(), current = ownedMount(sender);
    // Either end of a replacement can be ours, including the Apothecary's custom picker.
    // Direct dispatch has no metadata. A queued click on an absent group carries null.
    const next = onNextLine(input);
    if (!next && clickedMount !== undefined && clickedMount !== current && (mounts.has(clickedMount) || current?.groupId === group)) {
      input.handled = true;
    }
  }

  function over(player, talk) {
    const sender = player.getPacketSender();
    rememberBox(player, talk);
    return sender.getInterruptibleInterfaceOpens() > talk.opens || gone(player) || player.isLeavingWorld?.() === true
      || player.getTeleportSerial() !== talk.serial
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner)
      || covered(player);
  }

  /** Ends the talk and closes its own chatbox, never another's. */
  function end(player, talk) {
    if (talk.ended) return;
    talk.ended = true;
    talk.onEnd?.();
    own(talk.owner);
    if (talks.get(player) === talk) talks.delete(player);
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    const replaced = () => sender.getChatboxOwner() === talk.owner && sender.getSubInterfaceAt(CHATBOX_TARGET) && !mounted(sender);
    if (replaced()) {
      // A make menu is where the box was: closing the box would close that. A menu of the talk's is dropped by a
      // dialogue that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      // closeCreationMenu emits no close event. Cancel playback once closing our old group is safe.
      const cleanup = new (class extends Task {
        execute() {
          if (replaced() && player.isRegistered()) return;
          if (pending.get(player) === this) pending.delete(player);
          this.stop();
          if (talk.cancel) talk.cancel();
          else sender.closeChatboxFor(talk.owner);
        }
      })(1, talk, false);
      pending.set(player, cleanup);
      TaskManager.submit(cleanup);
      return;
    }
    if (talk.cancel) {
      talk.cancel();
      return;
    }
    sender.closeChatboxFor(talk.owner);
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
  }

  function begin(player) {
    const talk = { serial: player.getTeleportSerial() };
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    const sender = player.getPacketSender();
    own(talk.owner);
    talk.mount = ownedMount(sender);
    if (talk.mount) mounts.add(talk.mount);
    talk.opens = sender.getInterruptibleInterfaceOpens();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const open = player.getDialogueManager().getOwner() === talk.owner
          || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (open && !over(player, talk)) return;
        end(player, talk);
        this.stop();
      }
    })());
  }

  /**
   * Plays a talk of `npcId`'s: `variant` of `page`, with the steps `select(steps)` leaves of it, or with neither the talk
   * the NPC has for this player. `onEnd` runs once however it ends. False when there is none.
   */
  function play(player, npcId, { npc = null, page, variant, select, onEnd } = {}) {
    const talk = begin(player);
    talk.onEnd = onEnd;
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    talk.finish = { type: "end" };
    const request = {
      player, npc, npcId, handled: false,
      beforeSelect() {
        if (talk.ended || talks.get(player) !== talk) return false;
        if (!over(player, talk)) return true;
        end(player, talk);
        return false;
      },
      afterSelect: () => rememberBox(player, talk),
      select: (steps) => [...(select ? select(steps) ?? [] : steps), talk.finish],
      ...(variant ? { variant: { page, variant }, exact: true } : {}),
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      if (talks.get(player) === talk) talks.delete(player);
      return false;
    }
    if (talk.ended) {
      request.cancel?.();
      return true;
    }
    talk.cancel = request.cancel;
    // A talk that starts with a menu has no dialogue yet, only its chatbox.
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    if (talk.owner) watch(player, talk);
    return true;
  }

  /** One box of its own (an ItemStatementDialogue, say, at index 0). */
  function showBox(player, dialogue) {
    const talk = begin(player);
    talk.owner = Object.freeze({});
    const finish = new ActionDialogue(1, { execute: () => end(player, talk) });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue).add(finish), talk.owner);
    watch(player, talk);
  }

  /** The talk itself has moved its player, and goes on. */
  function carried(player) {
    const talk = talks.get(player);
    if (talk) talk.serial = player.getTeleportSerial();
  }

  /** Lets go of the talk, for a scene that starts from its line. */
  function release(player) {
    const talk = talks.get(player);
    if (talk?.owner) end(player, talk);
  }

  /**
   * Every Continue comes through here before the dialogue under it hears of it. With the talk over, a Continue of its own
   * box closes that; one of another's box is left to that box, with no talk behind it to go on.
   */
  function checkContinue(event) {
    const { player } = event, sender = player.getPacketSender();
    pending.get(player)?.execute();
    if (event.groupId !== sender.getChatboxGroupId()) return;
    // A Continue on its way as a make menu took the box's place: left to go on, it would close the menu.
    if (owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      event.handled = true;
      return;
    }
    const talk = talks.get(player);
    if (!talk) return;
    const own = sender.getChatboxOwner() === talk.owner;
    if (over(player, talk)) {
      end(player, talk);
      if (own) event.handled = true;
      return;
    }
    // Chatbox opens do not emit interface:opened. Resume an owned Continue here so the next
    // box is known before another packet can replace it. The hat buttons have their own handler.
    if (!own || event.opId !== undefined || event.groupId === 140 || event.groupId === 219) return;
    event.handled = true;
    player.getDialogueManager().handleResume(event.buttonId, event.action);
    rememberBox(player, talk);
  }

  /** A talk's first line or menu comes as it starts: its `startedOn` names the talk in the events of its menus. */
  function noteStart(event) {
    const talk = talks.get(event.player);
    if (talk && !talk.owner) talk.startedOn = event.startedOn;
  }

  /** A window opened over the talk ends it at once, and stays open itself. The talk's own boxes send no such event. */
  function windowOpened({ player }) {
    const talk = talks.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  /** An explicit transcript end takes the same scoped exit as falling off the last line. */
  function terminal(event) {
    const talk = talks.get(event.player);
    if (!talk || event.step?.type !== "end") return;
    if (event.step !== talk.finish && (!talk.startedOn || talk.startedOn !== event.startedOn)) return;
    // A message-only transcript (inspecting the table) ends inside npc-dialogue:start.
    // Its action already owns the chain, but the request has not returned its cancel handle yet.
    talk.owner ??= event.player.getDialogueManager().getOwner();
    event.handled = true;
    end(event.player, talk);
  }

  /**
   * A menu's option is picked without a Continue. Before the quest's own handlers, which leave an event with `end` alone.
   * Main's menu closes every interface first, so a prompt opened over it since shows in the count alone.
   */
  function checkPick(event) {
    const { player } = event, talk = talks.get(player);
    if (!talk?.startedOn || talk.startedOn !== event.startedOn) return;
    if (!over(player, talk)) return;
    event.end = true;
    end(player, talk);
  }

  /** Registered before the quest's own dialogue handlers. */
  function register() {
    api.onCustomEvent("player:input", checkReply);
    api.onInterfaceActionClick(checkContinue);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("npc-dialogue:line", noteStart);
    api.onCustomEvent("npc-dialogue:menu", noteStart);
    api.onCustomEvent("npc-dialogue:action", terminal);
    api.onCustomEvent("npc-dialogue:hook", checkPick);
    api.onCustomEvent("npc-dialogue:choice", checkPick);
  }

  return { play, showBox, carried, rememberBox, release, register, own };
}

module.exports = { createGuard, covered };
