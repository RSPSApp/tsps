/**
 * Every chatbox of Heroes' Quest: the talks, the lines and boxes at its doors, chest and cabinet, and the item boxes. Each
 * starts with an owner of its own, which its boxes and menus carry, and is over when its player is taken out of it (moved,
 * teleporting, in a forced move or dead), when any other chatbox comes in its place, or when a window opens over it: a main
 * interface, a make menu or a prompt for an amount or a text. What is still open then goes on to nothing: no line, no stage,
 * no item, no reward. Ours: no public recording has a talk cut short.
 *
 * It ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { taken } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

/** The packets that answer a chatbox: both reach its boxes and menus. */
const ANSWERS = new Set(["dialogue_continue", "widget_action"]);

module.exports = function createTalks(api, { page }) {
  const { Task, TaskManager, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  /** Player -> { owner, cancel, valid, and its `origin` }: whose chatboxes are the talk's own, and where it began. */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  /** A click that sets the player walking afresh, or to something. */
  const WALKS = /^(move|movement_input|pathfind|teleport|world_map_click|(npc|object|player|world_entity)_option|ground_item_action|(item|spell)_on_\w+)$/;
  const walks = (packet) => WALKS.test(packet?.type) || (packet?.type === "inventory_use_on" && packet.target?.kind !== "inventory");
  /** Player -> how many of those clicks they have made. */
  const clicks = new WeakMap();

  /**
   * Where a talk began. An item is used without stopping the walk under way (UseItemPacketListener.itemOnItem), so `walk` lets
   * the steps of that walk go on: the tile that counts is the one it ends on. A new click ends that.
   */
  const origin = (player) => {
    const queue = player.getMovementQueue();
    return {
      serial: player.getTeleportSerial(), tile: player.getLocation().clone(),
      walk: queue.hasPendingWork() ? clicks.get(player) ?? 0 : null, stepped: queue.getLastMoveCycle(),
    };
  };
  /** Follows the walk that was under way at the start, for `left`. */
  function follow(player, start) {
    if (start.walk === null) return;
    const queue = player.getMovementQueue(), stepped = queue.getLastMoveCycle();
    if (start.walk !== (clicks.get(player) ?? 0)) {
      start.walk = null;
      return;
    }
    if (stepped !== start.stepped) Object.assign(start, { tile: player.getLocation().clone(), stepped });
    if (!queue.hasPendingWork()) start.walk = null;
  }
  /** Whether the player has died, gone or been moved since, or walked off but for the walk they were on. */
  function left(player, start) {
    if (player.isRegistered() === false || taken(player) || player.getForceMovement() != null
      || player.getTeleportSerial() !== start.serial) return true;
    follow(player, start);
    return !start.tile.equals(player.getLocation());
  }

  /** Whether a window is up over the chatbox: a main interface, a make menu in the chatbox's place, or a prompt. */
  function covered(player) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
  function mounted(sender) {
    return sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();
  }

  /** Whether the player has left the talk, or a chatbox that is not the talk's or a window is up. */
  function over(player, talk) {
    const sender = player.getPacketSender();
    return left(player, talk) || !talk.valid()
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner)
      || covered(player);
  }

  /** Ends the talk and closes its own chatbox, never another's. */
  function end(player, talk) {
    if (talks.get(player) === talk) talks.delete(player);
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (sender.getChatboxOwner() === talk.owner && !mounted(sender)) {
      // A make menu is where the box was: closing the box would close that. A menu of the talk's is dropped by a
      // dialogue that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
      return true;
    }
    if (talk.cancel) return talk.cancel();
    sender.closeChatboxFor(talk.owner);
    if (dialogues.getOwner() === talk.owner) dialogues.reset();
    return true;
  }

  function begin(player, valid = () => true) {
    const talk = { ...origin(player), valid };
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    if (talk.owner) owners.add(talk.owner);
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

  /** Plays a variant of the quest's page, or `{ page, variant }`, cut down by `select`; false when there is none. */
  function play(player, npcId, variant, { select = (steps) => steps, npc = null, valid } = {}) {
    const talk = begin(player, valid);
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { end(player, talk); return []; } };
    const request = {
      player, npc, npcId, exact: true, handled: false,
      variant: typeof variant === "string" ? { page, variant } : variant,
      select: (steps) => [...select(steps), finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      talks.delete(player);
      return false;
    }
    talk.cancel = request.cancel;
    // A menu can be the first box, before there is a dialogue chain (repeat duty).
    talk.owner = player.getPacketSender().getChatboxOwner() ?? player.getDialogueManager().getOwner();
    watch(player, talk);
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

  /**
   * "player:input": every answer to a box or menu comes through here before anything hears of it, a Continue's own packet
   * or a click on the widget; a menu's would otherwise close every window first. With the talk over, an answer to its own
   * box or menu goes to nothing. One to another's box is left to that box, with no talk behind it to go on.
   */
  function answered(input) {
    const { player, packet } = input;
    if (walks(packet)) clicks.set(player, (clicks.get(player) ?? 0) + 1);
    // Check before a second drag can put the original back, even within one tick.
    if (packet?.type === "inventory_move" || packet?.type === "widget_drag") {
      const active = talks.get(player);
      if (active && !active.valid()) end(player, active);
      return;
    }
    if (!ANSWERS.has(packet?.type)) return;
    const sender = player.getPacketSender(), talk = talks.get(player);
    if (packet.widgetId >>> 16 !== sender.getChatboxGroupId()) return;
    // An answer on its way as a make menu took the box's place: left to go on, it would close the menu.
    if (owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      input.handled = true;
      return;
    }
    if (!talk || !over(player, talk)) return;
    if (sender.getChatboxOwner() === talk.owner) input.handled = true;
    end(player, talk);
  }

  /** A window opened over the talk ends it at once, and stays open itself. The talk's own boxes send no such event. */
  function windowOpened({ player }) {
    const talk = talks.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  function register() {
    api.onCustomEvent("player:input", answered);
    api.onCustomEvent("interface:opened", windowOpened);
  }

  function cancel(player) {
    const talk = talks.get(player);
    if (talk) end(player, talk);
  }

  return { play, showBox, cancel, register };
};
