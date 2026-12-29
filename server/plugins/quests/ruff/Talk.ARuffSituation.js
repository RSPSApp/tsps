"use strict";

/**
 * Every talk of A Ruff Situation, and its menus and boxes. Each is played with an owner of its own and is over when its player
 * is taken out of it (moved, teleporting, in a forced move or dead), when another chatbox comes in its place, or when a window
 * opens over it: what is still on screen then goes on to nothing. Only the talk's own chatbox is closed, by the playback's
 * `cancel`. After Witch's House's and Shadows of Custodia's. Ours: in the public recordings a talk is only left by walking or by
 * another click.
 */
const { taken, onTheWay } = require("../../world/Landing");
/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHAT_MODAL = (162 << 16) | 568;
const CREATION_MENU = 270;
/** A sub-interface of these types takes the player's clicks; an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api, page) {
  const { Task, TaskManager, ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core;
  /** Player -> their talk. */
  const active = new WeakMap();
  /** Player -> a talk of theirs whose box a make menu has taken: closed once that has gone. */
  const deferred = new WeakMap();
  const settled = (player) => player.isRegistered?.() !== false && !taken(player) && player.getForceMovement?.() == null;
  const WALKS = /^(move|movement_input|pathfind|teleport|world_map_click|(npc|object|player|world_entity)_option|ground_item_action|(item|spell)_on_\w+)$/;
  const walks = (packet) => WALKS.test(packet?.type) || (packet?.type === "inventory_use_on" && packet.target?.kind !== "inventory");
  const clicks = new WeakMap();

  // As in Legends' Quest, follow only the steps already queued when this box opened.
  function origin(player) {
    const queue = player.getMovementQueue?.();
    return { tile: player.getLocation().clone(), area: player.getPrivateArea?.(), trip: onTheWay(player),
      walk: queue?.hasPendingWork?.() ? clicks.get(player) ?? 0 : null, stepped: queue?.getLastMoveCycle?.() };
  }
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
  function here(player) {
    const start = origin(player);
    return () => {
      if (!settled(player) || !start.trip() || player.getPrivateArea?.() !== start.area) return false;
      follow(player, start);
      return start.tile.equals(player.getLocation());
    };
  }

  // sendChatboxInterface updates the logical owner. A raw mount on the same child does not,
  // even when it has the same group. Remember its lifetime until the sender replaces it.
  const foreign = new WeakMap();
  function replaced(sender) {
    const mount = sender.getSubInterfaceAt(CHAT_MODAL);
    return !!mount && (mount === foreign.get(sender) || mount.groupId === CREATION_MENU);
  }

  /** A make menu closes without an event, so this is asked wherever a free chatbox is. */
  function flush(player) {
    const talk = deferred.get(player);
    if (!talk || replaced(player.getPacketSender())) return;
    deferred.delete(player);
    talk.cancel();
  }

  /** Whether a window is up over the chatbox: a main interface, a make menu or a prompt. */
  function covered(player) {
    flush(player);
    const sender = player.getPacketSender();
    return replaced(sender) || player.getInterfaceId() > 0 || sender.hasInputPrompt() || player.getCreationMenu() != null
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== sender.getChatboxGroupId() && MODAL_TYPES.has(type));
  }

  function over(player, talk) {
    const sender = player.getPacketSender();
    return talk.ended || !talk.here() || covered(player)
      || (talk.owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner);
  }

  function end(player, talk) {
    if (!talk || talk.ended) return;
    talk.ended = true;
    if (active.get(player) === talk) active.delete(player);
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    if (sender.getChatboxOwner() === talk.owner && replaced(sender)) {
      // The make menu is where the box was: closing the box would close it. The talk's own menu is dropped by a chain of its own.
      deferred.set(player, talk);
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
    } else talk.cancel?.();
  }

  /** A player's new talk; the one they were in is over. */
  function begin(player, there = here(player)) {
    end(player, active.get(player));
    const talk = { here: there };
    active.set(player, talk);
    return talk;
  }

  /** The steps with every way to their end closing the talk itself: the playback's own end closes whatever is open. */
  function closing(player, talk, steps) {
    const finish = { type: "play", play: () => { end(player, talk); return []; } };
    const own = (list) => list.map((step) => {
      if (step.type === "end") return finish;
      if (!Array.isArray(step.steps) && !Array.isArray(step.options)) return step;
      const copy = { ...step };
      if (Array.isArray(step.steps)) copy.steps = own(step.steps);
      if (Array.isArray(step.options)) copy.options = step.options.map((option) => (Array.isArray(option.steps) ? { ...option, steps: own(option.steps) } : option));
      return copy;
    });
    return [...own(steps), finish];
  }

  /**
   * Plays a variant of the quest's page and returns its owner, or null when there is none. `select` narrows or changes its
   * steps; `there` says whether the player is still where the talk is (their own tile, unless a scene moves them).
   */
  function play(player, npcId, variant, { select = (steps) => steps, npc = null, there } = {}) {
    const talk = begin(player, there);
    return start(player, talk, { player, npcId, npc, variant: { page, variant }, exact: true, handled: false,
      select: (steps) => closing(player, talk, select(steps)) });
  }

  /** A question of the quest's own, answered by `options`: [words, what they do]. */
  function ask(player, npcId, prompt, options) {
    const talk = begin(player);
    const steps = [{ type: "choice", prompt, options: options.map(([text, run]) => ({ text, steps: [{ type: "play", play: () => { run(); return []; } }] })) }];
    return start(player, talk, { player, npcId, handled: false, steps: closing(player, talk, steps) });
  }

  /** What closes a chatbox of `owner`'s, and nothing of anything else's. */
  const closeOf = (player, owner) => () => {
    const manager = player.getDialogueManager();
    player.getPacketSender().closeChatboxFor(owner);
    if (manager.getOwner() === owner) manager.reset();
  };

  /** Closes a box of a scene's own, as a talk is closed. */
  function close(player, owner) {
    const box = { owner, cancel: closeOf(player, owner) };
    end(player, box);
    if (deferred.get(player) === box) watch(player, box);
  }

  /** One box of its own (an ItemStatementDialogue, say, at index 0). */
  function showBox(player, dialogue) {
    showBoxes(player, [dialogue]);
  }

  /** Keep the same owner through consecutive boxes and release only those boxes on the last Continue. */
  function showBoxes(player, boxes, then) {
    const talk = begin(player), chain = new DialogueChainBuilder();
    for (const box of boxes) chain.add(box);
    chain.add(new ActionDialogue(boxes.length, { execute() {
      const accepted = !over(player, talk) && player.getDialogueManager().getOwner() === talk.owner;
      end(player, talk);
      if (accepted) then?.(talk.here);
    } }));
    talk.owner = Object.freeze({});
    talk.cancel = closeOf(player, talk.owner);
    player.getDialogueManager().startDialogues(chain, talk.owner);
    watch(player, talk);
  }

  function start(player, talk, request) {
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) {
      if (active.get(player) === talk) active.delete(player);
      return null;
    }
    talk.cancel = request.cancel;
    if (talk.ended) { // by what its first line brought
      talk.cancel();
      return null;
    }
    talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    watch(player, talk);
    return talk.owner;
  }

  /** A look at the talk on every tick until it is gone. */
  function watch(player, talk) {
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (!over(player, talk) && (manager.getOwner() === talk.owner || sender.getChatboxOwner() === talk.owner)) return;
        end(player, talk);
        flush(player);
        if (deferred.get(player) === talk && player.isRegistered()) return;
        this.stop();
      }
    })());
  }

  function windowOpened({ player, targetUid }) {
    if (targetUid === CHAT_MODAL) {
      const sender = player.getPacketSender();
      foreign.set(sender, sender.getSubInterfaceAt(CHAT_MODAL));
    }
    const talk = active.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  /** "player:input", before a Continue or a menu's pick is dispatched: one of a talk that is over does nothing. */
  function answered(input) {
    const { player, packet } = input;
    if (walks(packet)) clicks.set(player, (clicks.get(player) ?? 0) + 1);
    const talk = active.get(player), hidden = deferred.get(player);
    if (!talk?.owner && !hidden) return;
    if (hidden) flush(player);
    const sender = player.getPacketSender();
    const lost = talk?.owner && over(player, talk);
    if (packet?.type === "dialogue_continue" && packet.widgetId >>> 16 === sender.getChatboxGroupId()
      && ((lost && sender.getChatboxOwner() === talk.owner) || (hidden && sender.getChatboxOwner() === hidden.owner))) {
      input.handled = true;
    }
    if (lost) end(player, talk);
  }

  /** The last listener of the page's lines and actions: what comes with one, or follows it, waits for the check. */
  function hold(event) {
    if (event.playing?.page !== page || event.end || event.skip) return;
    const { player } = event, talk = active.get(player);
    if (!talk) return;
    const checked = (run) => () => over(player, talk) ? end(player, talk) : run?.();
    if (event.kind !== "message") event.before = checked(event.before);
    event.after = checked(event.after);
  }

  /** The first listener of the page's menus and picks. */
  function check(event) {
    const talk = active.get(event.player);
    if (event.playing?.page !== page || !talk?.owner || !over(event.player, talk)) return;
    event.handled = event.end = true;
    end(event.player, talk);
  }

  /** For a step that comes ticks later: whether the talk the player is in now still goes on then. */
  function still(player) {
    const talk = active.get(player);
    return () => talk !== undefined && active.get(player) === talk && !over(player, talk);
  }

  /** Whether nothing but the quest's own talk is up: no window, no prompt, and no line, box or menu of anything else. */
  function free(player) {
    if (covered(player)) return false;
    const owner = active.get(player)?.owner, manager = player.getDialogueManager(), sender = player.getPacketSender();
    if (sender.getChatboxGroupId() >= 0 && (owner === undefined || sender.getChatboxOwner() !== owner)) return false;
    return !manager.isActive() || (owner !== undefined && manager.getOwner() === owner);
  }

  /** Ends whatever talk of the quest's is open. */
  const stop = (player) => end(player, active.get(player));

  function register() {
    api.onCustomEvent("npc-dialogue:action", hold);
    api.onCustomEvent("npc-dialogue:line", hold);
    api.onCustomEvent("npc-dialogue:choice", check);
    api.onCustomEvent("npc-dialogue:menu", check);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("player:input", answered);
  }

  return { play, ask, showBox, showBoxes, close, stop, still, free, settled, covered, register };
};
