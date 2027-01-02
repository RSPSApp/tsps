/**
 * Every chatbox of Legends' Quest: its transcripts, its runs of boxes and its menus. Each starts with an owner of its own,
 * which its boxes and menus carry, and is over when its player is taken out of it (moved, teleporting, in a forced move or
 * dead), when any other chatbox comes in its place, or when a window opens over it: a main interface, a make menu or a
 * prompt for an amount or a text. What is still open then goes on to nothing: no line, no stage, no item. Ours: no
 * recording has a talk cut short that way.
 *
 * A talk ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { taken } = require("../../world/Landing");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api) {
  const { World, Task, TaskManager, CountdownTask, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  /**
   * Player -> { owner, serial, cancel, startedOn, opens, onEnd }: whose chatboxes are the talk's own, the teleports so far
   * as it began, and the interfaces opened so far as its last menu came up.
   */
  const talks = new WeakMap();
  /** Every owner a talk has had. */
  const owners = new WeakSet();

  /** Dead, teleporting, out of the world, or in a forced move that has yet to land. */
  const gone = (player) => player.isRegistered() === false || taken(player) || player.getForceMovement() != null;

  /** A click that sets the player walking afresh, or to something. */
  const WALKS = /^(move|movement_input|pathfind|teleport|world_map_click|(npc|object|player|world_entity)_option|ground_item_action|(item|spell)_on_\w+)$/;
  const walks = (packet) => WALKS.test(packet?.type) || (packet?.type === "inventory_use_on" && packet.target?.kind !== "inventory");
  /** Player -> how many of those clicks they have made. */
  const clicks = new WeakMap();

  /**
   * Where a talk or a wait began. An item is used without stopping the walk under way, as everywhere (ItemActionPacketListener),
   * so `walk` lets the steps of that walk go on: the tile that counts is the one it ends on. A new click ends that.
   */
  const origin = (player) => {
    const queue = player.getMovementQueue();
    return {
      serial: player.getTeleportSerial(), tile: player.getLocation().clone(), area: player.getPrivateArea(),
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
  function left(player, start) {
    if (gone(player) || player.getTeleportSerial() !== start.serial || player.getPrivateArea() !== start.area) return true;
    follow(player, start);
    return !start.tile.equals(player.getLocation());
  }

  // The skillmulti selection closes its own menu before executing the action. Validate while still mounted.
  const choices = new WeakMap();
  const SKILLMULTI = 270;
  function creation(player, menu) {
    const sender = player.getPacketSender(), start = origin(player);
    sender.sendCreationMenu(menu);
    const opens = sender.getInterruptibleInterfaceOpens();
    const check = () => {
      if (player.getCreationMenu() !== menu) return false;
      const up = sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === SKILLMULTI;
      if (up && !left(player, start) && sender.getInterruptibleInterfaceOpens() === opens
          && !sender.hasInputPrompt() && player.getInterfaceId() <= 0 && sender.getChatboxGroupId() < 0) return true;
      if (up) sender.closeCreationMenu();
      else player.setCreationMenu(null);
      return false;
    };
    choices.set(menu, check);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, menu, false); }
      execute() { if (!check()) this.stop(); }
    })());
  }

  /** Whether a window is up over the chatbox: a main interface, a make menu in the chatbox's place, or a prompt. */
  function covered(player) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && MODAL_TYPES.has(type));
  }

  /** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  /** Whether the talk has ended, its player has been taken out of it, or something else is up in its place or over it. */
  function over(player, talk) {
    const sender = player.getPacketSender();
    return talk.ended === true || talks.get(player) !== talk || left(player, talk)
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner) || covered(player);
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
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
    } else if (talk.cancel) {
      talk.cancel();
    } else if (talk.owner) {
      sender.closeChatboxFor(talk.owner);
      if (dialogues.getOwner() === talk.owner) dialogues.reset();
    }
    talk.onEnd?.();
  }

  function begin(player, owner) {
    const talk = { owner, ...origin(player) };
    if (owner) owners.add(owner);
    talks.set(player, talk);
    return talk;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        const open = player.getDialogueManager().getOwner() === talk.owner
          || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (!talk.ended && open && !over(player, talk)) return;
        end(player, talk);
        this.stop();
      }
    })());
  }

  /** Plays `{ page, variant }`, its steps through `select`; false when there is none. */
  function play(player, npcId, variant, { npc = null, select = null } = {}) {
    const before = talks.get(player), talk = begin(player);
    // The last step ends the talk itself: the transcript's own end would close every interface the player has open.
    const finish = { type: "play", play: () => { end(player, talk); return []; } };
    const request = {
      player, npc, npcId, variant, exact: true, handled: false,
      select: (steps) => [...((select ? select(steps) : steps) ?? []), finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      if (before) talks.set(player, before); else talks.delete(player);
      return false;
    }
    talk.cancel = request.cancel;
    // One of its first steps may have ended it, or opened a talk of its own.
    if (talk.ended || talks.get(player) !== talk) return true;
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    if (talk.owner) owners.add(talk.owner);
    watch(player, talk);
    return true;
  }

  /**
   * Dialogue entries in order, each made by `(index, owner) => entry`; `then(player)` runs as the last is continued, and the
   * chatbox closes unless it opened another talk. `onEnd` runs however the talk goes. A last Continue that comes sooner than
   * `soonest` ticks after the talk began is answered on that tick: until then the box stays up, further Continues do
   * nothing, and what ends a talk still ends this one.
   */
  function show(player, entries, then = null, onEnd = null, soonest = 0) {
    const talk = begin(player, Object.freeze({})), builder = new DialogueChainBuilder();
    const due = World.getProcessCycle() + soonest;
    talk.onEnd = onEnd;
    entries.forEach((entry, index) => builder.add(entry(index, talk.owner)));
    const finish = () => {
      if (!over(player, talk)) then?.(player);
      end(player, talk);
    };
    builder.add(new ActionDialogue(entries.length, { execute: () => {
      const wait = due - World.getProcessCycle();
      if (wait > 0) TaskManager.submit(new CountdownTask(talk, wait, finish));
      else finish();
    } }, soonest > 0));
    player.getDialogueManager().startDialogues(builder, talk.owner);
    if (!talk.ended) watch(player, talk);
  }

  /** A titled menu of `[text, (player) => {}]` options. */
  function menu(player, title, options) {
    const talk = begin(player, Object.freeze({})), sender = player.getPacketSender();
    // The menu's own close comes before its pick is heard, so a prompt opened over it since shows in the count alone.
    const picked = (action) => () => {
      const stale = over(player, talk) || sender.getInterruptibleInterfaceOpens() > talk.opens;
      end(player, talk);
      if (!stale) action(player);
    };
    sender.withChatboxOwner(talk.owner, () => api.sendMultiChatboxPrompt(player, title, ...options.flatMap(([text, action]) => [text, picked(action)])));
    talk.opens = sender.getInterruptibleInterfaceOpens();
    watch(player, talk);
  }

  /** Ends the player's talk, if they are in one. */
  function stop(player) {
    const talk = talks.get(player);
    if (talk) end(player, talk);
  }

  /**
   * What follows a box or a click some ticks later: `run` is called unless its player has gone, been moved, stepped off
   * the tile or opened a window by then.
   */
  function after(player, ticks, run) {
    const start = origin(player), sender = player.getPacketSender();
    const opens = sender.getInterruptibleInterfaceOpens();
    TaskManager.submit(new CountdownTask({ player, unit: "legends-quest" }, ticks, () => {
      if (left(player, start) || covered(player) || sender.getInterruptibleInterfaceOpens() !== opens
          || sender.getChatboxGroupId() >= 0 || sender.getSubInterfaceAt(CHATBOX_TARGET)
          || player.getDialogueManager().isActive() || MultiChatboxPrompt.getPending(player)) return;
      run(player);
    }));
  }

  /**
   * "player:input", before anything answers it. With the talk over, a Continue or a pick of its own box closes that and goes
   * no further; what is another's is left to that, with no talk behind it to go on.
   */
  function beforeInput(input) {
    const { player, packet } = input;
    if (packet?.type !== "dialogue_continue") {
      if (walks(packet)) clicks.set(player, (clicks.get(player) ?? 0) + 1);
      const held = talks.get(player);
      if (held?.waiting && (["interface_close", "move", "emote"].includes(packet?.type)
          || (packet?.type === "varp_transmit" && packet.varpId === 173))) end(player, held);
      return;
    }
    const sender = player.getPacketSender(), talk = talks.get(player);
    if ((packet.widgetId >>> 16) === SKILLMULTI) {
      const check = choices.get(player.getCreationMenu());
      if (check && !check()) input.handled = true;
      return;
    }
    const own = (packet.widgetId >>> 16) === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner());
    // A Continue on its way as a make menu took the box's place: left to go on, it would close the menu.
    if (own && !mounted(sender)) input.handled = true;
    if (!talk?.owner || !over(player, talk)) return;
    if (own) input.handled = true;
    end(player, talk);
  }

  /** A transcript's first event names the talk in the ones that follow. */
  function noteStart(event) {
    const talk = talks.get(event.player);
    if (talk && !talk.owner) talk.startedOn = event.startedOn;
  }

  /** The transcript's menu about to come up is one more interface opened. */
  function noteMenu(event) {
    noteStart(event);
    const talk = talks.get(event.player);
    if (talk?.startedOn && talk.startedOn === event.startedOn) talk.opens = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  }

  /** A pick in a transcript's menu, before the quest's own handlers. */
  function checkPick(event) {
    const { player } = event, talk = talks.get(player);
    if (!talk?.startedOn || talk.startedOn !== event.startedOn) return;
    if (!over(player, talk) && !(player.getPacketSender().getInterruptibleInterfaceOpens() > talk.opens)) return;
    event.end = true;
    end(player, talk);
  }

  /** A window opened over the talk ends it at once, and stays open itself. The talk's own boxes send no such event. */
  function windowOpened({ player }) {
    const talk = talks.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  // During a transcript wait the idle chain, rather than a visible box, holds the owner.
  function during(player, cleanup, interruptible = Boolean(cleanup)) {
    const talk = talks.get(player);
    if (interruptible) talk.waiting = true;
    if (cleanup) talk.onEnd = cleanup;
    return () => {
      if (!over(player, talk) && player.getDialogueManager().getOwner() === talk.owner) return true;
      end(player, talk);
      return false;
    };
  }

  function logout({ player }) { stop(player); }

  /** Before the quest's own listeners. */
  function register() {
    api.onPlayerLogout(logout);
    api.onCustomEvent("player:input", beforeInput);
    api.onCustomEvent("interface:opened", windowOpened);
    for (const name of ["line", "condition", "action"]) api.onCustomEvent(`npc-dialogue:${name}`, noteStart);
    api.onCustomEvent("npc-dialogue:menu", noteMenu);
    api.onCustomEvent("npc-dialogue:hook", checkPick);
    api.onCustomEvent("npc-dialogue:choice", checkPick);
  }

  /** Whether the box that is up is the talk's own. */
  function holdsBox(player) {
    const talk = talks.get(player), sender = player.getPacketSender();
    return !!talk?.owner && mounted(sender)
      && sender.getChatboxOwner() === talk.owner && player.getDialogueManager().getOwner() === talk.owner;
  }
  /** That, with nothing yet to end the talk. */
  const ownsBox = (player) => holdsBox(player) && !over(player, talks.get(player));

  return { play, show, menu, creation, stop, after, during, gone, covered, holdsBox, ownsBox, register };
};
