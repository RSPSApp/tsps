/**
 * Every chatbox of Fairytale II: its talks, its item boxes and the box a beaten thief wakes to. Each starts with an owner of
 * its own, which its boxes and menus carry, and is over when its player is taken out of it (moved, teleporting, in a forced
 * move or dead), when any other chatbox comes in its place, or when a window opens over it: a main interface, a make menu or
 * a prompt for an amount or a text. What is still open then goes on to nothing: no line, no stage, no item, no reward. Ours:
 * no public recording has a talk cut short.
 *
 * A talk ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { taken } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api) {
  const { Task, TaskManager, CountdownTask, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  /**
   * Player -> { owner, serial, cancel, document, onEnd }: whose chatboxes are the talk's own, the teleports so far as it
   * began, and the document the talk itself has open and waits on.
   */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();
  const deferred = new WeakMap();

  // Creation menus replace the mount without changing the chatbox owner or emitting a close on selection.
  function flush(player) {
    const talk = deferred.get(player);
    if (!talk) return;
    const sender = player.getPacketSender();
    if (sender.getChatboxOwner() === talk.owner && sender.getSubInterfaceAt(CHATBOX_TARGET)) return;
    deferred.delete(player);
    if (talk.cancel) talk.cancel();
    else sender.closeChatboxFor(talk.owner);
  }

  /** Dead, teleporting, out of the world, or in a forced move that has yet to land. */
  const gone = (player) => player.isRegistered() === false || taken(player) || player.getForceMovement() != null;

  /** Whether a window is up over the chatbox: a main interface, a make menu in the chatbox's place, or a prompt. */
  function covered(player, own = null) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId(), main = player.getInterfaceId();
    return (main > 0 && main !== own) || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && groupId !== own && MODAL_TYPES.has(type));
  }

  /** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  /** Whether the player has died, left or been moved since, or a chatbox that is not the talk's or a window is up. */
  function over(player, talk) {
    const sender = player.getPacketSender();
    return talk.ended === true || sender.getInterruptibleInterfaceOpens() > talk.opens || gone(player) || player.getTeleportSerial() !== talk.serial
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner)
      || covered(player, talk.document);
  }

  /** Ends the talk and closes its own chatbox, never another's. */
  function end(player, talk) {
    if (talk.ended) return;
    talk.ended = true;
    if (talks.get(player) === talk) talks.delete(player);
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (talk.owner && sender.getChatboxOwner() === talk.owner && !mounted(sender)) {
      // A make menu is where the box was: closing the box would close that. A menu of the talk's is dropped by a
      // dialogue that takes over from it.
      deferred.set(player, talk);
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
    } else if (talk.cancel) {
      talk.cancel();
    } else if (talk.owner) {
      sender.closeChatboxFor(talk.owner);
      if (dialogues.getOwner() === talk.owner) dialogues.reset();
    }
    if (talk.document && player.getInterfaceId() === talk.document) {
      // Closing the current main group by name removes every interface, including the prompt being answered.
      player.setInterfaceId(-1);
      sender.closeInterface(talk.document);
    }
    talk.onEnd?.();
  }

  function begin(player) {
    flush(player);
    const talk = { serial: player.getTeleportSerial() };
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    talk.opens = player.getPacketSender().getInterruptibleInterfaceOpens();
    if (talk.owner) owners.add(talk.owner);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const open = !talk.ended && (talk.document != null || player.getDialogueManager().getOwner() === talk.owner
          || player.getPacketSender().getChatboxOwner() === talk.owner);
        if (open && !over(player, talk)) return;
        end(player, talk);
        flush(player);
        if (deferred.get(player) === talk && player.isRegistered()) return;
        this.stop();
      }
    })());
  }

  /** Plays `variant` ({ page, variant }; none: what Talk-to would pick) and returns whether there was one. */
  function play(player, npcId, variant, { npc = null, select = null } = {}) {
    const talk = begin(player);
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { end(player, talk); return []; } };
    const request = {
      player, npc, npcId, handled: false, variant, exact: variant !== undefined,
      select: (steps) => [...(select ? select(steps) : steps), finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      if (talks.get(player) === talk) talks.delete(player);
      return false;
    }
    talk.cancel = request.cancel;
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    watch(player, talk);
    return true;
  }

  /** One box of its own (an ItemStatementDialogue, say, at index 0); `onEnd` runs however it goes. */
  function showBox(player, dialogue, onEnd = null) {
    const talk = begin(player);
    talk.owner = Object.freeze({});
    talk.onEnd = onEnd;
    const finish = new ActionDialogue(1, { execute: () => end(player, talk) });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue).add(finish), talk.owner);
    watch(player, talk);
  }

  /** Whether nothing else has the player: they stand where they did, with no chat and no window up. */
  function idle(player, serial) {
    flush(player);
    return !gone(player) && player.getTeleportSerial() === serial && player.getPacketSender().getChatboxGroupId() < 0 && !covered(player);
  }

  /** The talk that follows a menu's pick a tick later: `play` runs then, unless something else has the player. */
  function next(player, play) {
    const serial = player.getTeleportSerial(), tile = player.getLocation().clone();
    TaskManager.submit(new CountdownTask({}, 1, () => {
      if (idle(player, serial) && tile.equals(player.getLocation())) play();
    }));
  }

  /**
   * A pause of the player's talk (an action's `wait`): `resume` runs `ticks` later, unless the talk is over by then.
   */
  function pause(player, ticks, resume) {
    const talk = talks.get(player);
    if (!talk) return;
    TaskManager.submit(new CountdownTask(talk, ticks, () => {
      if (talk.ended) return;
      if (over(player, talk)) end(player, talk);
      else resume();
    }));
  }

  /** The talk opens a document a tick later and waits on it: it goes on a tick after the player closes it where they stand. */
  function read(player, group, open, resume) {
    const talk = talks.get(player);
    if (!talk) return;
    const tile = player.getLocation().clone();
    TaskManager.submit(new CountdownTask(talk, 1, () => {
      if (talk.ended) return;
      if (over(player, talk)) return end(player, talk);
      talk.document = group;
      talk.opens++;
      open();
      talk.closed = () => {
        TaskManager.submit(new CountdownTask(talk, 1, () => {
          talk.document = null;
          if (talk.ended) return;
          if (over(player, talk) || !tile.equals(player.getLocation())) end(player, talk);
          else resume();
        }));
      };
    }));
  }

  /** "interface:closed": the document the talk waits on. */
  function documentClosed({ player, interfaceId }) {
    const talk = talks.get(player);
    if (!talk?.closed || talk.document !== interfaceId || talk.ended) return;
    const closed = talk.closed;
    talk.closed = null;
    closed();
  }

  /** Ends the player's talk from inside one of its steps. */
  function stop(player) {
    const talk = talks.get(player);
    if (talk) end(player, talk);
  }

  /**
   * Ordinary Continues reach this hook. Menu picks are dispatched earlier. A stale Continue of our own
   * box closes that; one of another's box is left to that box, with no talk behind it to go on.
   */
  function checkContinue(event) {
    const { player } = event, sender = player.getPacketSender();
    const talk = talks.get(player);
    // A Continue on its way as a make menu took the box's place: left to go on, it would close the menu.
    if (event.groupId === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      event.handled = true;
      return;
    }
    if (!talk?.owner || event.groupId !== sender.getChatboxGroupId() || !over(player, talk)) return;
    const own = sender.getChatboxOwner() === talk.owner;
    end(player, talk);
    if (own) event.handled = true;
  }

  /** A window opened over the talk ends it at once, and stays open itself. The talk's own boxes send no such event. */
  function windowOpened({ player }) {
    const talk = talks.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  // Each transcript line, menu and item box mounts one chatbox. A prompt answered between ticks adds an extra open.
  function noteBox(event) {
    const talk = talks.get(event.player);
    if (!talk) return;
    if (!talk.owner) talk.startedOn = event.startedOn;
    if (talk.startedOn === event.startedOn) talk.opens = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  }

  function noteLine(event) {
    const talk = talks.get(event.player);
    if (!talk) return;
    if (!talk.owner) talk.startedOn = event.startedOn;
    if (talk.startedOn !== event.startedOn || event.skip) return;
    // NpcDialogues builds several lines ahead. Count this one only as it is presented.
    const before = event.before;
    event.before = () => {
      before?.();
      noteBox(event);
    };
  }

  function checkPick(event) {
    const talk = talks.get(event.player);
    if (!talk?.startedOn || talk.startedOn !== event.startedOn || !over(event.player, talk)) return;
    event.end = true;
    end(event.player, talk);
  }

  // MultiChatboxPrompt handles a pick before interface click hooks and closes prompts in doing so.
  function beforeInput(input) {
    const { player, packet } = input;
    flush(player);
    const talk = talks.get(player);
    if (!talk?.owner) return;
    const sender = player.getPacketSender();
    if (packet?.type !== "dialogue_amount" && packet?.type !== "dialogue_input" && !over(player, talk)) return;
    if (packet?.type === "dialogue_continue" && sender.getChatboxOwner() === talk.owner
        && (packet.widgetId >>> 16) === sender.getChatboxGroupId()) input.handled = true;
    end(player, talk);
  }

  /** Before the quest's own listeners. */
  function register() {
    api.onCustomEvent("player:input", beforeInput);
    api.onCustomEvent("npc-dialogue:menu", noteBox);
    api.onCustomEvent("npc-dialogue:hook", checkPick);
    api.onCustomEvent("npc-dialogue:choice", checkPick);
    api.onInterfaceActionClick(checkContinue);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("interface:closed", documentClosed);
  }

  return { play, showBox, noteBox, noteLine, next, pause, read, stop, gone, idle, register };
};
