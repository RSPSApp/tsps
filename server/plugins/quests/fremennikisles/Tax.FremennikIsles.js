"use strict";

const { gone } = require("../../world/ScopedTalks");
const CHAT = (162 << 16) | 568;
const BUSY = 12393;
const RESET_CHAT_BACKGROUND = 2379;
const NPC_LINE = 231, PLAYER_LINE = 217, ITEM_BOX = 193, MENU = 219;
const RUN = 173, EMOTES = 216;
const LINES = new Set([NPC_LINE, PLAYER_LINE, ITEM_BOX]);

/**
 * One tax conversation, including the gap between the merchant's question and the answer.
 * The packet trace keeps busy through that gap (t4928-4966). Interruption is our policy:
 * a new conversation must never inherit an answer or a payment from the last one.
 */
module.exports = function createTaxTalks(api, page) {
  const { Task, TaskManager, DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = api.core;
  const active = new Map(), mounts = new WeakSet(), amounts = new WeakSet();

  function end(talk) {
    if (!talk || active.get(talk.player) !== talk) return;
    const { player, sender, owner, mount, amount } = talk;
    active.delete(player);
    talk.watch?.stop();
    if (amount && player.getEnteredAmountAction() === amount) {
      if (player.getEnteredSyntaxAction()) player.setEnteredAmountAction(null);
      else sender.abortInputPrompt();
    }
    if (owner) sender.closeChatboxFor(owner, mount);
    talk.cancel?.();
    if (talk.busy != null && sender.getBusyWrites?.() === talk.busy) sender.sendVarbit(BUSY, 0);
  }

  /** A window elsewhere, such as equipment stats, leaves the talk alone. Only one on the chatbox itself replaces it. */
  function valid(talk) {
    const { player, sender, npc, queue } = talk;
    if (active.get(player) !== talk || api.core.Server.isShuttingDown() || gone(player) || player.isLeavingWorld?.()
      || npc?.isRegistered?.() === false || player.getPrivateArea?.() !== talk.area
      || !talk.tile.equals(player.getLocation()) || queue.getLastMoveCycle?.() !== talk.step
      || player.getTeleportSerial?.() !== talk.serial || player.getTeleportStarts?.() !== talk.starts
      || player.getForceMovementGeneration?.() !== talk.force || queue.getBlockMovementGeneration?.() !== talk.block
      || sender.getSubInterfaceAt(CHAT) !== talk.mount
      || (!talk.paid && !talk.eligible())) return false;
    if (talk.amount) return player.getEnteredAmountAction() === talk.amount && !player.getEnteredSyntaxAction();
    return sender.getChatboxOwner() === talk.owner && !sender.hasInputPrompt();
  }

  function check(talk) {
    if (valid(talk)) return true;
    end(talk);
    return false;
  }

  /** A box of the talk went up: its next one, or the same one again after Play rebuilt the chat pane. */
  function presented(talk, mount) {
    if (!mount || active.get(talk.player) !== talk) return;
    const owner = talk.sender.getChatboxOwner();
    if (!owner || (talk.owner && talk.owner !== owner)) return;
    talk.owner = owner;
    talk.mount = mount;
    if (LINES.has(mount.groupId)) mounts.add(mount);
  }

  function notice(event) {
    const talk = active.get(event.player);
    if (!talk || event.npc !== talk.npc || event.playing?.page !== page || event.playing.variant !== talk.variant) return;
    event.onPresented = (mount) => presented(talk, mount);
  }

  function play(talk, resumed) {
    const finish = { type: "play", play() { end(talk); return []; } };
    function closing(steps) {
      return steps.map((step) => {
        if (step.type === "end") return finish;
        if (step.options) return { ...step, options: closing(step.options) };
        if (step.steps) return { ...step, steps: closing(step.steps) };
        return step;
      });
    }
    const request = {
      player: talk.player, npc: talk.npc, npcId: talk.npcId, exact: true,
      variant: { page, variant: talk.variant },
      beforeSelect: () => check(talk),
      select(steps) {
        const own = talk.select ? talk.select(steps) : steps;
        const first = resumed ? own.findIndex(step => step.type === "condition") : 0;
        return [...closing(own.slice(Math.max(first, 0))), finish];
      },
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    talk.cancel = request.cancel;
    if (!request.handled) end(talk);
    return request.handled;
  }

  function begin({ player, npc, npcId }, variant, eligible, select) {
    end(active.get(player));
    if (api.core.Server.isShuttingDown() || gone(player) || player.isLeavingWorld?.() || !eligible()) return false;
    const sender = player.getPacketSender(), queue = player.getMovementQueue();
    if (queue.hasPendingWork()) queue.reset();
    const talk = {
      player, npc, npcId, sender, queue, eligible, variant, select,
      tile: player.getLocation().clone(), area: player.getPrivateArea?.(),
      step: queue.getLastMoveCycle?.(), block: queue.getBlockMovementGeneration?.(),
      serial: player.getTeleportSerial?.(), starts: player.getTeleportStarts?.(),
      force: player.getForceMovementGeneration?.(),
    };
    active.set(player, talk);
    if (!play(talk, false)) return false;
    const writes = sender.getBusyWrites?.();
    talk.watch = new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (!check(talk)) return this.stop();
        if (talk.busy == null && !sender.getVarbit(BUSY) && sender.getBusyWrites?.() === writes) {
          sender.sendVarbit(BUSY, 1);
          talk.busy = sender.getBusyWrites?.();
        }
      }
    })();
    TaskManager.submit(talk.watch);
    return true;
  }

  function ask(player) {
    const talk = active.get(player);
    if (!talk || !check(talk)) return;
    const { sender } = talk;
    talk.cancel();
    talk.owner = talk.cancel = undefined;
    talk.mount = sender.getSubInterfaceAt(CHAT);
    const action = {
      acceptsZero: true,
      cancel() { end(talk); },
      execute(value) {
        if (talk.amount !== action || !check(talk)) return;
        player.setEnteredAmountAction(null);
        talk.amount = undefined;
        talk.entered = value;
        play(talk, true);
      },
    };
    amounts.add(action);
    talk.amount = action;
    player.setEnteredAmountAction(action);
    sender.sendEnterAmountPrompt("Enter amount:");
  }

  function receipt(event, itemId) {
    const talk = active.get(event.player);
    if (!talk) return;
    talk.paid = true;
    talk.owner ??= {};
    event.handled = true;
    const box = new ItemStatementDialogue(0, itemId, event.text);
    const send = box.send.bind(box);
    // Play sends the box again on a new mount. Only the box: the sound and the payment stay with the first.
    box.send = (player) => {
      send(player);
      presented(talk, talk.sender.getSubInterfaceAt(CHAT));
    };
    const chain = new DialogueChainBuilder()
      .add(box)
      .add(new ActionDialogue(1, { execute() { end(talk); } }));
    talk.sender.sendInterfaceScript(RESET_CHAT_BACKGROUND);
    event.player.getDialogueManager().startDialogues(chain, talk.owner);
  }

  function input(event) {
    const { player, packet, clickedAmount, clickedMount } = event;
    if (!packet) return;
    const talk = active.get(player);
    if (packet.type === "dialogue_amount" && "clickedAmount" in event) {
      const current = player.getEnteredAmountAction();
      if (clickedAmount !== current && (amounts.has(clickedAmount) || amounts.has(current))) event.handled = true;
    }
    const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
      : packet.type === "widget_action" ? packet.groupId : -1;
    if (LINES.has(group) && clickedMount !== undefined) {
      const current = player.getPacketSender().getSubInterfaceAt(CHAT);
      if (clickedMount !== current && (mounts.has(clickedMount)
        || (mounts.has(current) && current.groupId === group))) event.handled = true;
    }
    if (!talk) return;
    if (packet.type === "move" || packet.type === "movement_input" || packet.type === "interface_close") return end(talk);
    if (talk.amount && ((packet.type === "varp_transmit" && packet.varpId === RUN)
      || (packet.type === "widget_action" && packet.groupId === EMOTES))) return end(talk);
    if (!check(talk) && LINES.has(group) && mounts.has(clickedMount)) event.handled = true;
  }

  /**
   * "gameframe:ready": Play rebuilt the chat pane. Lines and boxes were sent again, an amount prompt or a menu was not.
   * Such a question is over, so an answer given before Play cannot count. Talking to the merchant asks it again.
   */
  function redrawn({ player }) {
    const talk = active.get(player);
    if (talk && check(talk) && (talk.amount || talk.mount?.groupId === MENU)) end(talk);
  }

  function leave({ player }) {
    end(active.get(player));
  }

  function shutdown() {
    for (const talk of active.values()) end(talk);
  }

  function register() {
    api.onCustomEvent("npc-dialogue:line", notice);
    api.onCustomEvent("npc-dialogue:menu", notice);
    api.onCustomEvent("player:input", input);
    api.onCustomEvent("gameframe:ready", redrawn);
    api.onPlayerLogout(leave);
    api.onPlayerDisconnect(leave);
    api.onServerShutdown(shutdown);
  }

  function canPay(player, payment) {
    const talk = active.get(player);
    // A choice has already passed beforeSelect and the core has closed its menu.
    if (!payment) {
      if (!talk || talk.paid || !talk.eligible()) return false;
      talk.paid = true;
      return true;
    }
    if (talk && !talk.paid && check(talk)) return true;
    payment.handled = true;
    return false;
  }

  return {
    register, begin, ask, receipt, canPay,
    entered: player => active.get(player)?.entered,
    paid: player => active.get(player)?.paid === true,
  };
};
