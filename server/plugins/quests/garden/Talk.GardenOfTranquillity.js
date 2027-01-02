/**
 * The opening audience and the Wise Old Man's test use "npc-dialogue:start" so each talk owns its boxes and
 * can be cancelled. It ends, and nothing more of it is said, given or moved on, once
 * - the player is taken out of it: dead, teleporting, in a forced move or moved elsewhere;
 * - another chatbox, of whatever kind, a creation menu, or an amount or text prompt takes its place, or a main interface (a
 *   bank) opens over it.
 * What took its place stays as it is. A walk or another click closes the chat by itself.
 * These interruption rules are local safeguards.
 */
const { gone } = require("../../world/ScopedTalks");
const { onNextLine } = require("../../world/NextLine");

const DIALOGUE_GROUPS = new Set([231, 217, 229, 193]);
const CHATBOX_TARGET = (162 << 16) | 568;
/** The interface types that hold the main screen: a modal, and one the client also closes by itself. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createTalks(api, page) {
  const { Task, TaskManager, ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt } = api.core;
  const MENU = MultiChatboxPrompt.OPTIONS_WIDGET_ID >>> 16;
  /** The tile a talk started on, one object for all its events -> the talk. */
  const talks = new WeakMap();
  /** Player -> their latest talk: { player, serial, owner, cancel, over }. */
  const latest = new WeakMap();
  /** The talk whose first events are being answered: they come before "npc-dialogue:start" returns. */
  let starting = null;
  let epoch = 0;

  function onShutdown() {
    epoch++;
  }

  function onClear({ player }) {
    const talk = latest.get(player);
    if (talk?.garden && !talk.over) end(talk);
  }

  /** Whether another chatbox, or an amount or text prompt, is up in the talk's place. */
  function displaced(talk) {
    const { player, owner } = talk;
    const sender = player.getPacketSender();
    const group = sender.getChatboxGroupId();
    // Prompt scripts count as opens even before a feature installs its answer action.
    // Each new chatbox mount accounts for one open of the talk's own.
    const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    if (talk.verdict && (!mount || mount.groupId !== group || sender.getChatboxOwner() !== owner)) return true;
    if (talk.verdict && player.getDialogueManager().getCurrent() !== talk.verdict) return true;
    if (mount && mount !== talk.mount && sender.getChatboxOwner() === owner) {
      // A raw remount of the menu has no answer of ours, even at the same target.
      if (talk.question || (group === MENU && talk.mount?.groupId === group)) return true;
      talk.mount = mount;
      talk.opens++;
    }
    return player.getInterfaceId() > 0 || sender.hasInputPrompt() || sender.getInterruptibleInterfaceOpens() > talk.opens
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== group && MODAL_TYPES.has(type))
      || (sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner);
  }

  function interrupted(talk) {
    const { player } = talk;
    return (talk.garden && (player.isLeavingWorld?.() || player.getForceMovementGeneration?.() !== talk.forced
      || talk.epoch !== epoch || player.getPacketSender().getMinimapStateWrites() !== talk.map))
      || player.isLoggingOut() || player.getTeleportStarts() !== talk.teleports
      || player.getInterfaceOpens() !== talk.modals
      || player.getPacketSender().getBusyWrites() !== talk.busy
      || player.getMovementQueue().getBlockMovementGeneration() !== talk.blocks;
  }

  const lost = (talk) => (talk.diplomacy && interrupted(talk)) || !talk.tile.equals(talk.player.getLocation()) || gone(talk.player) || talk.serial !== talk.player.getTeleportSerial() || displaced(talk);

  /** Ends the talk and closes its own box, and nothing that has come in its place. */
  function end(talk) {
    talk.over = true;
    talk.forget?.();
    const { player, owner } = talk, sender = player.getPacketSender(), manager = player.getDialogueManager();
    const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    if (sender.getChatboxOwner() === owner && mount !== talk.mount
      && (talk.garden || talk.verdict || ((talk.question || talk.mount?.groupId === MENU) && mount?.groupId === talk.mount.groupId))) {
      sender.closeChatboxFor(owner, talk.mount);
      talk.cancel?.();
    } else if (sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHATBOX_TARGET) && !mounted(sender)) {
      talk.covered = true;
      // A make menu has taken the mount. Drop the old dialogue and pending choice without unmounting it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
    } else if (talk.cancel) talk.cancel();
    else {
      sender.closeChatboxFor(owner);
      if (manager.getOwner() === owner) manager.reset();
    }
  }

  // A creation pick unmounts the menu without a close event. Release only the old owner,
  // after the pick has had a chance to install a new box of its own.
  function releaseCovered(talk) {
    const { player, owner } = talk, sender = player.getPacketSender();
    if (sender.getChatboxOwner() === owner && sender.getSubInterfaceAt(CHATBOX_TARGET)
      && player.isRegistered() !== false) return;
    talk.covered = false;
    if (talk.cancel) talk.cancel();
    else sender.closeChatboxFor(owner);
  }

  /** The player's talk, ended if it has lost them. */
  function endIfLost(player) {
    const talk = latest.get(player);
    if (talk && !talk.over && lost(talk)) end(talk);
  }

  /** A look at the talk on every tick until its last box is gone. */
  function watch(talk) {
    const { player } = talk, manager = player.getDialogueManager();
    const sender = player.getPacketSender();
    talk.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    talk.opens = sender.getInterruptibleInterfaceOpens();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (!talk.over && lost(talk)) end(talk);
        if (talk.covered) {
          releaseCovered(talk);
          if (talk.covered) return;
        }
        const on = manager.getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
        if (!talk.over && on) return;
        if (latest.get(player) === talk) latest.delete(player);
        talk.over = true;
        this.stop();
      }
    })());
  }

  /** A menu's pick reaches its talk before `endBeforeContinue` can: the talk ends here, and the pick does nothing. */
  function refusePick(event) {
    const talk = talks.get(event.startedOn);
    if (!talk || (!talk.over && !lost(talk))) return;
    end(talk);
    event.handled = true;
    event.end = true;
  }

  /** Every line names the tile its talk started on. */
  function noteTalk({ startedOn }) {
    if (starting && startedOn) talks.set(startedOn, starting);
  }

  /** Runs before a Continue is answered: one on a box that took the talk's place is that box's own. */
  function endBeforeContinue(event) {
    const { player, clickedMount, groupId } = event;
    // Both Continue and ordinary widget clicks arrive here. Pending menus guard their own replies.
    if (groupId === MENU ? MultiChatboxPrompt.getPending(player) : !DIALOGUE_GROUPS.has(groupId)) return;
    const talk = latest.get(player), next = onNextLine(event);
    if (!next && talk?.garden && clickedMount !== undefined && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET)) {
      event.handled = true;
      endIfLost(player);
      return;
    }
    endIfLost(player);
    if (!talk?.diplomacy || talk.over || talk.owner !== player.getPacketSender().getChatboxOwner()) return;
    if (!next && clickedMount !== undefined && clickedMount !== talk.mount) {
      event.handled = true;
      return;
    }
    if (!talk.verdict || event.groupId !== talk.mount.groupId) return;
    // Scope activation to this Continue and pin the next line before another
    // packet or gameframe redraw can replace its mount.
    event.handled = true;
    talk.continuing = true;
    try {
      player.getDialogueManager().handleResume(event.buttonId, event.action);
    } finally {
      talk.continuing = false;
    }
    if (talk.verdict && !talk.over) pinVerdict(talk);
  }

  function pinVerdict(talk) {
    talk.verdict = undefined;
    if (lost(talk)) return end(talk);
    talk.verdict = talk.player.getDialogueManager().getCurrent();
  }

  function mounted(sender) {
    return sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();
  }

  function endUnderWindow({ player, targetUid, type }) {
    const talk = latest.get(player);
    // mountSubInterface emits this event even when it reuses the group and
    // leaves the logical owner intact. Native dialogue presentations do not.
    if ((talk?.verdict || talk?.garden) && !talk.over && targetUid === CHATBOX_TARGET) return end(talk);
    if (talk && !talk.over && MODAL_TYPES.has(type) && displaced(talk)) end(talk);
  }

  // A menu answer otherwise closes every interface before the choice event.
  function beforeReply(input) {
    const { player, packet } = input;
    const talk = latest.get(player);
    if (!talk) return;
    const sender = player.getPacketSender();
    if (talk.covered) {
      releaseCovered(talk);
      if (talk.covered && packet.type === "dialogue_continue") {
        sender.afterInterfaceRemoval(() => { if (talk.covered) releaseCovered(talk); });
      }
    }
    if (talk.garden && (packet.type === "dialogue_amount" || packet.type === "dialogue_input")) endIfLost(player);
    if (packet.type !== "dialogue_continue") return;
    if (!talk?.owner || sender.getChatboxOwner() !== talk.owner || packet.widgetId >>> 16 !== sender.getChatboxGroupId()) return;
    if (!talk.over && !lost(talk)) return;
    input.handled = true;
    if (!talk.over) end(talk);
  }

  return {
    /** Registered once, before the quest's own listeners, which leave an event with `end` alone. */
    register() {
      for (const name of ["line", "menu", "action"]) api.onCustomEvent(`npc-dialogue:${name}`, noteTalk);
      api.onCustomEvent("npc-dialogue:hook", refusePick);
      api.onCustomEvent("npc-dialogue:choice", refusePick);
      api.onCustomEvent("interface:opened", endUnderWindow);
      api.onCustomEvent("player:input", beforeReply);
      api.onCustomEvent("player:interaction-cleared", onClear);
      api.onServerShutdown(onShutdown);
      api.onInterfaceActionClick(endBeforeContinue);
    },
    consumeVerdict(player, owner) {
      const talk = latest.get(player);
      if (!talk?.verdict || talk.over || talk.owner !== owner || !talk.continuing
        || player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET) !== talk.mount) return false;
      talk.verdict = undefined;
      return true;
    },
    stop(player) {
      const talk = latest.get(player);
      if (talk && !talk.over) end(talk);
    },
    // The transcript installs an idle action before calling wait. Interface 133
    // must use that chain's owner, including a retake that starts with wait.
    hold(player, forget) {
      const talk = starting ?? latest.get(player);
      const owner = player.getDialogueManager().getOwner();
      if (!talk?.diplomacy || talk.over || !owner || (talk.owner && talk.owner !== owner)) return;
      talk.owner = owner;
      talk.forget = forget;
      return {
        show(group) {
          const sender = player.getPacketSender();
          sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(group));
          talk.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
          talk.question = true;
          if (talk.opens !== undefined) talk.opens++;
        },
        stale(clickedMount) {
          return clickedMount !== undefined && clickedMount !== talk.mount;
        },
        pinVerdict() {
          if (!talk.over) pinVerdict(talk);
        },
        closeQuestion() {
          const sender = player.getPacketSender();
          if (sender.getChatboxOwner() !== owner || !sender.closeSubInterfaceMount(talk.mount)) return false;
          talk.question = false;
          return true;
        },
        valid() {
          if (talk.over || latest.get(player) !== talk) return false;
          if (!lost(talk) && player.getDialogueManager().getOwner() === owner) return true;
          end(talk);
          return false;
        },
      };
    },
    play(player, npcId, variant, npc, { select, diplomacy = false, garden = false } = {}) {
      if (gone(player) || (garden && player.isLeavingWorld?.())) return false;
      const talk = { player, tile: player.getLocation().clone(), serial: player.getTeleportSerial(), owner: undefined, cancel: undefined, over: false };
      if (garden) {
        talk.garden = true;
        talk.forced = player.getForceMovementGeneration?.();
        talk.epoch = epoch;
        talk.map = player.getPacketSender().getMinimapStateWrites();
      }
      if (diplomacy || garden) {
        talk.diplomacy = true;
        talk.teleports = player.getTeleportStarts();
        talk.modals = player.getInterfaceOpens();
        talk.busy = player.getPacketSender().getBusyWrites();
        talk.blocks = player.getMovementQueue().getBlockMovementGeneration();
      }
      const finish = { type: "play", play: () => { end(talk); return []; } };
      const request = {
        player, npc, npcId, variant: { page, variant }, exact: true, handled: false,
        select: (steps) => [...(select ? select(steps) : steps), finish],
        beforeSelect: () => {
          if (talk.over || latest.get(player) !== talk) return false;
          if (!lost(talk) && player.getPacketSender().getChatboxOwner() === talk.owner) {
            talk.mount = undefined; // The prompt removes itself before running the choice.
            return true;
          }
          end(talk);
          return false;
        },
      };
      starting = talk;
      try {
        api.emitCustomEvent("npc-dialogue:start", request);
      } finally {
        starting = null;
      }
      if (!request.handled) return false;
      talk.cancel = request.cancel;
      // A talk that opens with a menu has only the menu's owner so far.
      talk.owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
      if (!talk.owner) return true;
      latest.set(player, talk);
      watch(talk);
      return true;
    },
  };
};
