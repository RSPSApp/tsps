"use strict";

// World 307 t1222-1268 and t2195-2199. The guard speaks directly in the
// unfinished cellar. Only the rebuilt bank uses the separate warning screen.
const warnings = require("../../world/warningscreens/Shared.WarningScreens");
const { gone } = require("../../world/ScopedTalks");
const { loadTranscripts } = require("../QuestRuntime");
const WARNING = 2;
const BUSY = 12393;
const CHATBOX = (162 << 16) | 568;
const CONTINUE = 5;
const GUARD = "the-sect-of-scabaras-talking-to-sophanem-guard-when-entering-the-tunnels";
const SCARED = 596;
const WORRIED = 597;
const TERRIFIED = 598;
const NEUTRAL = 588;
const QUESTION = 554;
const EXPRESSIONS = [
  SCARED, NEUTRAL, SCARED, NEUTRAL, WORRIED, NEUTRAL, WORRIED, NEUTRAL,
  SCARED, NEUTRAL, WORRIED, QUESTION, TERRIFIED, NEUTRAL, SCARED,
];

module.exports = function createCellar(api) {
  const { Animation, DialogueChainBuilder, NpcDialogue, NpcIdentifiers, PlayerDialogue, Task, TaskManager } = api.core;
  const active = new Map();
  const guardMounts = new WeakSet();

  function closeLine(trip) {
    const { player, mount } = trip;
    if (!mount) return;
    const manager = player.getDialogueManager();
    if (manager.getOwner() === trip) manager.reset();
    player.getPacketSender().closeChatboxFor(trip, mount);
    trip.mount = null;
  }

  function cancel({ player }) {
    const trip = active.get(player);
    if (!trip) return;
    active.delete(player);
    closeLine(trip);
    const sender = player.getPacketSender();
    if (sender.getBusyWrites() === trip.busy) sender.sendVarbit(BUSY, 0);
  }

  function lost(trip) {
    const { player, mount } = trip;
    const sender = player.getPacketSender();
    return gone(player) || player.isQueuedToLeave() || player.isLoggingOut()
      || !trip.tile.equals(player.getLocation()) || player.getTeleportSerial() !== trip.serial
      || player.getTeleportStarts() !== trip.teleports || player.getInterfaceOpens() !== trip.opens
      || player.getMovementQueue().getBlockMovementGeneration() !== trip.blocks
      || sender.getBusyWrites() !== trip.busy || sender.getMinimapStateWrites() !== trip.map
      || sender.getInterruptibleInterfaceOpens() !== trip.windows || sender.hasInputPrompt()
      || sender.getSubInterfaceAt(CHATBOX) !== trip.panel
      || (mount && (sender.getChatboxOwner() !== trip || player.getDialogueManager().getOwner() !== trip));
  }

  function pin(trip) {
    const sender = trip.player.getPacketSender();
    trip.panel = sender.getSubInterfaceAt(CHATBOX);
    trip.windows = sender.getInterruptibleInterfaceOpens();
  }

  function climb(trip) {
    closeLine(trip);
    trip.player.getMovementQueue().reset();
    trip.player.performAnimation(new Animation(trip.animation));
    pin(trip);
  }

  function show(trip) {
    const { player, lines, index } = trip;
    const step = lines[index];
    const expression = EXPRESSIONS[index];
    const line = step.player
      ? new PlayerDialogue(0, step.player, expression)
      : new NpcDialogue(0, NpcIdentifiers.SOPHANEM_GUARD, step.text, "Bank Guard", expression);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line), trip);
    pin(trip);
    trip.mount = trip.panel;
    if (trip.mount) guardMounts.add(trip.mount);
    else cancel(trip);
  }

  function reply(event) {
    const { player, clickedMount, groupId, childId } = event;
    const trip = active.get(player);
    // A queued Continue can reach a new NPC in the same widget after our
    // watcher has already released the old conversation.
    if (guardMounts.has(clickedMount) && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX)) {
      event.handled = true;
      return;
    }
    if (!trip?.mount || groupId !== trip.mount.groupId) return;
    if (lost(trip)) {
      cancel(trip);
      return;
    }
    event.handled = true;
    if (childId !== CONTINUE || (clickedMount !== undefined && clickedMount !== trip.mount)) return;
    if (++trip.index === trip.lines.length) climb(trip);
    else show(trip);
  }

  function start(player, animation, land, first) {
    const sender = player.getPacketSender();
    if (active.has(player) || gone(player) || player.isQueuedToLeave() || player.isLoggingOut()
      || sender.getVarbit(BUSY) || sender.hasInputPrompt() || player.getInterfaceId() > 0) return;
    const trip = {
      player, animation, land, tile: player.getLocation().clone(), serial: player.getTeleportSerial(),
      opens: player.getInterfaceOpens(), teleports: player.getTeleportStarts(),
      blocks: player.getMovementQueue().getBlockMovementGeneration(), map: sender.getMinimapStateWrites(),
    };
    if (first !== undefined) {
      const lines = loadTranscripts(api)["Contact!"].variants[GUARD];
      trip.lines = lines.slice(0, first ? EXPRESSIONS.length : 1);
      trip.index = 0;
      const count = warnings.state(player, WARNING);
      if (count < warnings.SHOWN_ENOUGH) warnings.setState(player, WARNING, count + 1);
    }
    sender.sendVarbit(BUSY, 1);
    trip.busy = sender.getBusyWrites();
    active.set(player, trip);
    if (trip.lines) show(trip);
    else climb(trip);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, trip, false); }
      execute() {
        if (active.get(player) !== trip) return this.stop();
        const valid = !lost(trip);
        if (valid && trip.mount) return;
        this.stop();
        cancel(trip);
        if (valid) land();
      }
    })());
  }

  function input({ player, packet }) {
    if (!active.has(player)) return;
    const answering = packet?.type === "dialogue_amount" || packet?.type === "dialogue_input";
    if (packet?.type === "move" || packet?.type === "interface_close"
      || (answering && player.getPacketSender().hasInputPrompt())) cancel({ player });
  }

  function shutdown() {
    for (const trip of active.values()) cancel(trip);
  }

  function register() {
    api.onInterfaceActionClick(reply);
    api.onCustomEvent("player:input", input);
    api.onCustomEvent("player:interaction-cleared", cancel);
    api.onPlayerLogout(cancel);
    api.onPlayerDisconnect(cancel);
    api.onServerShutdown(shutdown);
  }

  return { register, start };
};
