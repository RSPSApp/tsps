/**
 * Every talk of Another Slice of H.A.M., on the map and in its scenes. Each is played with an owner, which its boxes and menus
 * carry, and is over when its player is taken out of it (moved, teleporting, in a forced move, dead or gone), when any other
 * chatbox comes in its place, or when a window opens over it: a main interface, a make menu or a prompt for an amount or a
 * text. What is still open then goes on to nothing: no line, no stage, no item. It closes its own chatbox alone; another
 * feature's box, menu or window stays and works as its own. Ours: no public recording has a talk cut short that way.
 *
 * A scene moves its player itself, so its talk asks the scene (`here`) whether they are still in it instead.
 */
const { taken } = require("../../world/Landing");

const PAGE = "Another Slice of H.A.M.";
/** Where every chatbox is mounted, a make menu (group 270) included. */
const MAKE_MENU = 270;
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createSliceTalks(api) {
  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;
  /**
   * Player -> { owner, serial, here, cancel, startedOn, mount, opens }: whose chatboxes are the talk's own, the teleports so far as it
   * began, and the last owned chatbox mount with its expected interface-open count.
   */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  /** Whether a window is up over the chatbox: a main interface, a make menu in the chatbox's place, or a prompt. */
  function covered(player) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** A new map may finish loading after someone else has taken the chat or moved the player. */
  function waitingForMap(player) {
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    const serial = player.getTeleportSerial(), at = player.getLocation().clone();
    const opens = sender.getInterruptibleInterfaceOpens();
    return () => player.isRegistered() && !taken(player) && !player.getForceMovement()
      && player.getTeleportSerial() === serial && at.equals(player.getLocation())
      && opens === sender.getInterruptibleInterfaceOpens() && !covered(player)
      && !manager.isActive() && sender.getChatboxGroupId() < 0 && !sender.getSubInterfaceAt(CHATBOX_TARGET);
  }

  /** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
  function mounted(sender) {
    return sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();
  }

  // A make menu replaces the widget but leaves our old chatbox owner in PacketSender.
  // On a move, closeChatboxQuestion would then clear the choice but leave 270 on screen.
  // Retire that displaced box only on the move, while the engine is ending the question.
  function beforeMove(player) {
    const sender = player.getPacketSender(), owner = sender.getChatboxOwner();
    if (owners.has(owner) && sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === MAKE_MENU) {
      sender.closeChatboxFor(owner);
    }
  }

  /** Whether the player has died, left or been moved since, or a chatbox that is not the talk's or a window is up. */
  function over(player, talk) {
    const sender = player.getPacketSender();
    // Each new owned box counts once, even when the next line uses the same group.
    // A prompt answered between ticks leaves an extra open but no active action.
    const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    if (mount && mount !== talk.mount && sender.getChatboxOwner() === talk.owner && mounted(sender)) {
      talk.mount = mount;
      talk.opens++;
    }
    return sender.getInterruptibleInterfaceOpens() > talk.opens
      || player.isRegistered() === false || taken(player) || player.getForceMovement() != null
      || (talk.here ? !talk.here() : player.getTeleportSerial() !== talk.serial)
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner)
      || covered(player);
  }

  /** Ends the talk and closes its own chatbox, never another's. */
  function end(player, talk = talks.get(player)) {
    if (!talk) return;
    if (!talk.ended) talk.onEnd?.();
    talk.ended = true;
    if (talks.get(player) === talk) talks.delete(player);
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (talk.owner && sender.getChatboxOwner() === talk.owner && !mounted(sender)) {
      // A make menu is where the box was: closing the box would close that. A menu of the talk's is dropped by a
      // dialogue that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return;
    }
    talk.cancel?.();
  }

  /**
   * For an action step that ends the talk there: it closes its own box alone (an event's `end` closes every interface up).
   * `then()` is what comes instead.
   */
  function stop(event, then) {
    event.handled = false;
    event.end = false;
    event.wait = () => {
      end(event.player);
      then?.();
    };
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    const sender = player.getPacketSender();
    talk.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    talk.opens = sender.getInterruptibleInterfaceOpens();
    owners.add(talk.owner);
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
   * Plays a variant of the quest's page; false when there is none. `select(steps)` narrows it, `npc` is who is talked to,
   * `here()` a scene's own answer to whether the player is still in it, and `onEnd()` runs as the talk is over, however it ends.
   */
  function play(player, npcId, variant, { select, npc = null, here = null, onEnd = null } = {}) {
    end(player);
    const talk = { serial: player.getTeleportSerial(), here, onEnd };
    talks.set(player, talk);
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { end(player, talk); return []; } };
    const request = {
      player, npc, npcId, variant: { page: PAGE, variant }, exact: true, handled: false,
      select: (steps) => [...(select ? select(steps) : steps), finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      talks.delete(player);
      return false;
    }
    talk.cancel = request.cancel;
    // One that is only a game message is over as it starts.
    if (talk.ended) {
      talk.cancel();
      return true;
    }
    // A talk that starts with a menu has only its chatbox yet.
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    watch(player, talk);
    return true;
  }

  /** Whether the player's talk is still on: its boxes, or a pause of its own between two of them. */
  function isOn(player) {
    const talk = talks.get(player);
    return !!talk && !over(player, talk) && (player.getDialogueManager().getOwner() === talk.owner
      || player.getPacketSender().getChatboxOwner() === talk.owner);
  }

  /** The talk has itself taken its player elsewhere (Oldak's sphere): it goes on from there. */
  function landed(player) {
    const talk = talks.get(player);
    if (talk) talk.serial = player.getTeleportSerial();
  }

  /**
   * Every Continue comes through here before the dialogue under it hears of it. With the talk over, a Continue of its own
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
    if (!talk || event.groupId !== sender.getChatboxGroupId() || !over(player, talk)) return;
    const own = sender.getChatboxOwner() === talk.owner;
    end(player, talk);
    if (own) event.handled = true;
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

  api.onInterfaceActionClick(checkContinue);
  api.onCustomEvent("interface:opened", windowOpened);
  api.onCustomEvent("npc-dialogue:line", noteStart);
  api.onCustomEvent("npc-dialogue:menu", noteStart);
  api.onCustomEvent("npc-dialogue:hook", checkPick);
  api.onCustomEvent("npc-dialogue:choice", checkPick);

  return { PAGE, beforeMove, waitingForMap, play, end, stop, isOn, landed };
};
