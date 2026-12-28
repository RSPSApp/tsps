"use strict";

const { taken, onTheWay, aboard } = require("../../world/Landing");
const CHAT_MODAL = (162 << 16) | 568;
const CREATION_MENU = 270;
const MODAL_TYPES = new Set([0, 3]);

/** A talk of the quest's ends when the player is taken out of it, even if nobody presses Continue. A move of the quest's own carries it along (`carried`). */
module.exports = function createTalks(api, page) {
  const { Task, TaskManager, ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core;
  const active = new WeakMap(), deferred = new WeakMap();
  const settled = (player) => player.isRegistered?.() !== false && !taken(player) && player.getForceMovement?.() == null;
  const here = (player) => {
    const sameTile = aboard(player), sameTrip = onTheWay(player);
    return () => settled(player) && sameTrip() && sameTile();
  };

  const replaced = (sender) => sender.getSubInterfaceAt(CHAT_MODAL)?.groupId === CREATION_MENU;

  // Skillmulti closes without an event. Flush before checking for a free box, even between ticks.
  function flush(player) {
    const talk = deferred.get(player);
    if (!talk || replaced(player.getPacketSender())) return;
    deferred.delete(player);
    talk.cancel();
  }

  function covered(player) {
    flush(player);
    const sender = player.getPacketSender();
    return player.getInterfaceId?.() > 0 || sender.hasInputPrompt() || player.getCreationMenu?.() != null
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== sender.getChatboxGroupId() && MODAL_TYPES.has(type));
  }

  const busy = (player) => !settled(player) || covered(player) || player.getPacketSender().getChatboxGroupId() >= 0;

  function over(player, talk) {
    const sender = player.getPacketSender();
    return talk.ended || (talk.eligible && !talk.eligible()) || !talk.here() || covered(player)
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner);
  }

  /** A delayed effect belongs to the exact playback that scheduled it. */
  function during(player, run) {
    const talk = active.get(player);
    return () => {
      if (talk && active.get(player) === talk && !over(player, talk)) run();
    };
  }

  function end(player, talk) {
    if (!talk || talk.ended) return;
    talk.ended = true;
    if (active.get(player) === talk) active.delete(player);
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    if (sender.getChatboxOwner() === talk.owner && replaced(sender)) {
      // Skillmulti took the mount without clearing the old box. Drop the pending choice
      // while a chain is active, as Witch's House does. Closing the mount would take both.
      deferred.set(player, talk);
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
    } else talk.cancel();
  }

  function play(player, npcId, variant, select, npc = null, eligible = null) {
    const talk = { here: here(player), eligible };
    const request = { player, npcId, npc, variant: { page, variant }, exact: true, select, handled: false };
    active.set(player, talk);
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled || !request.cancel) {
      active.delete(player);
      return request.handled;
    }
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    talk.cancel = request.cancel;
    talk.owner = manager.getOwner() ?? sender.getChatboxOwner();
    if (!talk.owner) {
      active.delete(player);
      return true;
    }
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (!over(player, talk) && (manager.getOwner() === talk.owner || sender.getChatboxOwner() === talk.owner)) return;
        end(player, talk);
        if (deferred.get(player) === talk) {
          flush(player);
          if (deferred.get(player) === talk && player.isRegistered()) return;
        }
        this.stop();
      }
    })());
    return true;
  }

  function windowOpened({ player }) {
    const talk = active.get(player);
    if (talk?.owner && over(player, talk)) end(player, talk);
  }

  // Before MultiChatboxPrompt can clear the window or dispatch a choice.
  function answered(input) {
    const { player, packet } = input;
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

  function endsAt(event) {
    const talk = active.get(event.player);
    if (!talk?.owner || !over(event.player, talk)) return false;
    event.handled = event.end = true;
    end(event.player, talk);
    return true;
  }

  function hold(event) {
    if (event.playing?.page !== page || event.end || event.skip) return;
    const { player } = event, talk = active.get(player);
    if (!talk) return;
    const checked = (run) => () => over(player, talk) ? end(player, talk) : run?.();
    if (event.kind !== "message") event.before = checked(event.before);
    event.after = checked(event.after);
  }

  function check(event) {
    if (event.playing?.page === page) endsAt(event);
  }

  function carried({ player }) {
    const talk = active.get(player);
    if (talk) talk.here = here(player);
  }

  function cancel(player, owner) {
    const talk = active.get(player);
    if (talk?.owner === owner) end(player, talk);
  }

  // A menu clears the manager before dispatching its choice. The transcript still owns the next line.
  const owner = player => active.get(player)?.owner;
  return { play, owner, carried, cancel, settled, busy, covered, during, here, endsAt, hold, check, windowOpened, answered };
};
