"use strict";

const { gone } = require("../../world/ScopedTalks");
const { tileOf } = require("../../world/LastClick");
const CHATBOX = (162 << 16) | 568;
const DIALOGUE_GROUPS = new Set([231, 217, 229, 193]);
const PRAYER_BOOK = 541;
const MODAL = new Set([0, 3]);
const ALL_SETTINGS = 134;

/** A conversation and the short hold it hands off to each own their chatbox. */
function createPassage(api, common) {
  const { Task, TaskManager, CacheDefinitions } = api.core;
  const active = new Map();
  let shutdownGeneration = 0;
  const issued = new WeakSet();

  function remember(job) {
    job.mount = job.player.getPacketSender().getSubInterfaceAt(CHATBOX);
    if (DIALOGUE_GROUPS.has(job.mount?.groupId)) issued.add(job.mount);
  }

  // Native pages and redraws can be replaced before the next task tick.
  function observe(request) {
    const previous = request.onPresented;
    request.onPresented = mount => {
      const job = active.get(request.player);
      const out = request.player.getPacketSender();
      if (job && job.owner === out.getChatboxOwner() && mount === out.getSubInterfaceAt(CHATBOX)) remember(job);
      previous?.(mount);
    };
  }

  /** As Player.busy(): the game goes on beside All Settings and a panel registered as not blocking it. */
  function allowsPlay(windowId) {
    return windowId < 0 || windowId === ALL_SETTINGS
      || api.core.CustomInterfaceRegistry.get(windowId)?.lifecycle?.blocksGameplay === false;
  }

  function unavailable(player) {
    return gone(player) || player.isLeavingWorld?.() || player.isLoggingOut() || api.core.Server.isShuttingDown();
  }

  function checkpoint(job) {
    const { player } = job;
    job.from = tileOf(player);
    job.area = player.getPrivateArea();
    job.serial = player.getTeleportSerial();
  }

  function end(job) {
    const { player, owner, mount } = job;
    if (active.get(player) !== job) return;
    active.delete(player);
    if (job.task.isRunning()) job.task.stop();
    const out = player.getPacketSender();
    if (owner) out.closeChatboxFor(owner, mount);
    job.cancel?.();
    job.release?.();
  }

  /** A make menu takes the chatbox without taking its owner. */
  function ownsChatbox(player, owner) {
    const out = player.getPacketSender();
    return out.getChatboxOwner() === owner && out.getSubInterfaceAt(CHATBOX)?.groupId === out.getChatboxGroupId();
  }

  /** Nothing else asks for the player: no blocking window or prompt, and the chatbox free or `owner`'s. */
  function undisturbed(player, owner) {
    const out = player.getPacketSender(), windowId = player.getInterfaceId();
    return allowsPlay(windowId) && !out.isBusyModal() && !out.hasInputPrompt()
      && (owner ? ownsChatbox(player, owner) : !out.getSubInterfaceAt(CHATBOX))
      && !out.getOpenSubInterfaces().some(m => m.targetUid !== CHATBOX && m.groupId !== windowId && MODAL.has(m.type));
  }

  /** A talk ends under anything newer. A trip under way (`advance`) goes on beside windows, prayers and emotes. */
  function valid(job) {
    const { player, owner } = job;
    if (active.get(player) !== job) return false;
    const out = player.getPacketSender();
    if (!unavailable(player) && player.getForceMovementGeneration?.() === job.forced && player.getTeleportStarts() === job.starts
      && player.getTeleportSerial() === job.serial && job.from.equals(player.getLocation()) && player.getPrivateArea() === job.area
      && player.getMovementQueue().getBlockMovementGeneration?.() === job.generation
      && (job.advance || (player.getInterfaceOpens() === job.windows && out.getBusyWrites?.() === job.busyWrites && undisturbed(player, owner)))
      && (!job.ready || job.ready())) {
      if (ownsChatbox(player, owner)) remember(job);
      return true;
    }
    end(job);
    return false;
  }

  function watch(job) {
    const { player } = job;
    checkpoint(job);
    job.busyWrites = player.getPacketSender().getBusyWrites?.();
    job.windows = player.getInterfaceOpens();
    job.starts = player.getTeleportStarts();
    job.generation = player.getMovementQueue().getBlockMovementGeneration?.();
    job.forced = player.getForceMovementGeneration?.();
    remember(job);
    active.set(player, job);
    job.task = new (class extends Task {
      constructor() { super(1, job, false); }
      execute() {
        if (valid(job)) job.advance?.();
      }
      stop() { super.stop(); end(job); }
    })();
    TaskManager.submit(job.task);
  }

  function retire({ player }) {
    const job = active.get(player);
    if (job) end(job);
  }

  function play(player, npcId, variant, npc = null, ready = null) {
    retire({ player });
    if (unavailable(player) || player.getMovementQueue().isMovementBlocked()) return false;
    const job = { player, ready };
    const request = { player, npcId, npc, exact: true, variant: { page: common.PAGE, variant },
      beforeSelect: () => valid(job) };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) return false;
    job.owner = player.getPacketSender().getChatboxOwner();
    job.cancel = request.cancel;
    if (job.owner) watch(job);
    return true;
  }

  function input(event) {
    const { player, packet } = event, job = active.get(player);
    if (!job && !issued.has(event.clickedMount)) return;
    const out = player.getPacketSender();
    const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
      : packet.type === "widget_action" ? packet.groupId : null;
    if (DIALOGUE_GROUPS.has(group) && event.clickedMount !== undefined) {
      const current = out.getSubInterfaceAt(CHATBOX);
      if (event.clickedMount !== current && (issued.has(event.clickedMount)
        || (issued.has(current) && current.groupId === group))) {
        event.handled = true;
        return;
      }
    }
    if (!job) return;
    if (packet.type === "dialogue_input" || packet.type === "dialogue_amount") {
      if (out.hasInputPrompt() && !job.advance) end(job);
      return;
    }
    // Ground and Wanderer clicks during the blackout leave the arrival intact (3335, 1626).
    if (job.advance && (packet.type === "move" || packet.type === "npc_option") && valid(job)) {
      event.handled = true;
      return;
    }
    if (job.advance && packet.type !== "move" && packet.type !== "dialogue_continue") return;
    if (packet.type === "move" || packet.type === "interface_close" || packet.type === "emote"
      || (packet.type === "widget_action" && (packet.groupId === PRAYER_BOOK
        || packet.widgetId === CacheDefinitions.getComponentId("orbs:prayerbutton")))) {
      end(job);
      return;
    }
    if (packet.type !== "dialogue_continue" || !DIALOGUE_GROUPS.has(group)) return;
    const own = out.getChatboxOwner() === job.owner && packet.widgetId >>> 16 === out.getChatboxGroupId();
    if ((!valid(job) || job.advance) && own) event.handled = true;
  }

  function opened({ player, type, targetUid, groupId }) {
    const job = active.get(player);
    if (!job || !MODAL.has(type)) return;
    const out = player.getPacketSender();
    if (targetUid === CHATBOX && out.getChatboxOwner() === job.owner && out.getChatboxGroupId() === groupId) remember(job);
    else if (!job.advance) end(job);
  }

  function shutdown() {
    shutdownGeneration++;
    for (const job of active.values()) end(job);
  }

  api.onCustomEvent("player:input", input);
  api.onCustomEvent("interface:opened", opened);
  api.onCustomEvent("player:death-began", retire);
  api.onPlayerLogout(retire);
  api.onServerShutdown(shutdown);
  return { shutdownGeneration: () => shutdownGeneration, observe, play, watch, undisturbed, checkpoint, end, retire };
}

module.exports = { createPassage };
