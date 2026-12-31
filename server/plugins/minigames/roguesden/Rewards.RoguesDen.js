"use strict";

/**
 * The two reward items: the Rogue's equipment crate's choice of one piece (or a kit) and the
 * Rogue kit's build menu, both exactly as the Wiki transcripts print them. Choosing a piece also
 * feeds the collection log; all five set the minigame's collection varbit.
 */
const Common = require("./Common.RoguesDen");

const PIECES_ATTRIBUTE = "rogues-den:pieces";
const COLLECTION_VARBIT = 12012;
const PIECES = [
  { label: "Mask.", id: 5554, bit: 1, line: "Opening the crate, you find a Rogue mask." },
  { label: "Top.", id: 5553, bit: 2, line: "Opening the crate, you find a Rogue top... how convenient." },
  { label: "Trousers.", id: 5555, bit: 4, line: "Opening the crate, you find a pair of Rogue trousers." },
  { label: "Boots.", id: 5557, bit: 8, line: "Opening the crate, you find a pair of Rogue boots." },
  { label: "Gloves.", id: 5556, bit: 16, line: "Opening the crate, you find a pair of Rogue gloves." },
];
const KITS = [
  { label: "Spade", id: 952 },
  { label: "Chisel", id: 1755 },
  { label: "Rope", id: 954 },
  { label: "Tinderbox", id: 590 },
];

const { gone } = require("../../world/ScopedTalks");
const CHAT_TARGET = (162 << 16) | 568;
const BUSY = 12393;
const RUN_TOGGLE = 173;
const EMOTES = 216;
const ATMOSPHERE = (161 << 16) | 1;
const offers = new Map();

function stillHeld({ player, slot, item }) {
  return player.getInventory().getItems()[slot] === item
    && item?.getId() === Common.itemIds.rogueCrate && item.getAmount() === 1;
}

function available(player) {
  return !gone(player) && !player.isLeavingWorld?.() && !player.isLoggingOut?.()
    && !player.isLocked?.() && !player.getMovementQueue?.()?.isMovementBlocked?.();
}

function uninterrupted(offer) {
  const { player } = offer, sender = player.getPacketSender();
  return offers.get(player) === offer && available(player) && stillHeld(offer)
    && player.getTeleportSerial?.() === offer.serial && player.getTeleportStarts?.() === offer.starts
    && player.getForceMovementGeneration?.() === offer.force
    && player.getMovementQueue?.()?.getBlockMovementGeneration?.() === offer.block
    && player.getInterfaceOpens?.() === offer.windows && !sender.hasInputPrompt()
    && sender.getInterruptibleInterfaceOpens() === offer.opens
    && sender.getSubInterfaceAt(ATMOSPHERE) === offer.atmosphere
    && sender.getBusyWrites() === offer.writes && !sender.isBusyModal()
    && sender.getMinimapStateWrites() === offer.minimap && offer.camera();
}

function current(offer) {
  const sender = offer.player.getPacketSender();
  return uninterrupted(offer) && sender.getChatboxOwner() === offer
    && sender.getSubInterfaceAt(CHAT_TARGET) === offer.mount;
}

function retire({ player }) {
  const offer = offers.get(player);
  if (!offer) return;
  offers.delete(player);
  if (offer.task?.isRunning()) offer.task.stop();
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() === offer) {
    Common.core().MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(offer, offer.mount);
  }
  if (offer.ownsBusy && sender.getBusyWrites() === offer.writes && !sender.isBusyModal()
      && player.getInterfaceId?.() !== Common.core().Bank.MAIN_INTERFACE_ID) {
    sender.sendVarbit(BUSY, 0);
  }
}

function shutdown() {
  for (const offer of offers.values()) retire(offer);
}

function interrupt({ player, packet }) {
  if (!offers.has(player)) return;
  if (["move", "interface_close", "emote"].includes(packet.type)
      || (packet.type === "dialogue_amount" || packet.type === "dialogue_input") && player.getPacketSender().hasInputPrompt()
      || packet.type === "varp_transmit" && packet.varpId === RUN_TOGGLE
      || packet.type === "widget_action" && packet.groupId === EMOTES) {
    retire({ player });
  }
}

// Group 219 checks the queued mount before invoking beforeSelect. Veto a covered menu
// here, before the dispatcher can close a later window.
function show(offer, title, options) {
  const { player } = offer, sender = player.getPacketSender();
  function beforeSelect() {
    if (current(offer)) return true;
    if (offers.get(player) === offer) retire(offer);
    return false;
  }
  if (!sender.withChatboxOwner(offer, () =>
    Common.core().MultiChatboxPrompt.showPrompt("RoguesDen", player, title, options, beforeSelect))) {
    retire(offer);
    return;
  }
  offer.mount = sender.getSubInterfaceAt(CHAT_TARGET);
  offer.opens = sender.getInterruptibleInterfaceOpens();
}

function redeem(offer, piece) {
  const { player, slot } = offer;
  // Closing the menu itself can run other plugins.
  if (offers.get(player) !== offer) return;
  const valid = uninterrupted(offer);
  retire(offer);
  if (!valid) return;
  const inventory = player.getInventory();
  const id = piece?.id ?? Common.itemIds.rogueKit;
  if (!piece && inventory.getAmount(id) > 0 && !inventory.getAddableAmount(new (Common.core().Item)(id, 1))) {
    player.sendMessage(Common.message("full"));
    return;
  }
  inventory.deleteAtSlot(slot, 1, false);
  Common.give(player, id, 1);
  player.sendMessage(piece?.line ?? "Opening the crate, you find a Rogue kit.");
  if (!piece) return;
  Common.api().emitCustomEvent("collection-log:obtain", { player, itemId: piece.id });
  const mask = (Number(player.getAttribute(PIECES_ATTRIBUTE)) || 0) | piece.bit;
  player.setAttribute(PIECES_ATTRIBUTE, mask);
  if ((mask & 31) === 31) player.getPacketSender().sendVarbit(COLLECTION_VARBIT, 1);
}

function openCrate({ player, slot, item }) {
  retire({ player });
  if (!available(player) || !stillHeld({ player, slot, item })) return true;
  const sender = player.getPacketSender();
  const { Task, TaskManager, MultiChatboxPrompt } = Common.core();
  // World 384, ticks 1559-1566: one busy interval across both pages.
  const ownsBusy = !sender.getVarbit(BUSY);
  if (ownsBusy) sender.sendVarbit(BUSY, 1);
  const offer = { player, slot, item, ownsBusy, writes: sender.getBusyWrites(),
    serial: player.getTeleportSerial?.(), starts: player.getTeleportStarts?.(),
    force: player.getForceMovementGeneration?.(), block: player.getMovementQueue?.()?.getBlockMovementGeneration?.(),
    atmosphere: sender.getSubInterfaceAt(ATMOSPHERE),
    windows: player.getInterfaceOpens?.(), minimap: sender.getMinimapStateWrites(), camera: sender.watchCamera() };
  offers.set(player, offer);
  offer.task = new (class extends Task {
    constructor() { super(1, offer, false); }
    stop() {
      super.stop();
      if (offers.get(player) === offer) retire(offer);
    }
    execute() {
      if (offers.get(player) !== offer) return this.stop();
      if (!current(offer) || !MultiChatboxPrompt.getPending(player)) retire(offer);
    }
  })();
  TaskManager.submit(offer.task);
  show(offer, "What can you see in the crate?", [
    "A piece of Rogue equipment.", () => {
      if (offers.get(player) !== offer) return;
      if (!uninterrupted(offer)) return retire(offer);
      show(offer, "Which outfit piece do you want?",
        PIECES.flatMap((piece) => [piece.label, () => redeem(offer, piece)]));
    },
    "A Rogue kit.", () => redeem(offer),
  ]);
  return true;
}

function buildKit(event) {
  const { player } = event;
  if (!Common.hasItem(player, Common.itemIds.rogueKit)) return false;
  const api = Common.api();
  api.sendMultiChatboxPrompt(player, "What do you want to make?",
    ...KITS.flatMap((kit) => [kit.label, () => {
      player.getPacketSender().sendInterfaceRemoval();
      const inventory = player.getInventory();
      const kits = inventory.getAmount(Common.itemIds.rogueKit);
      if (kits < 1) return;
      // Consuming the last kit frees its slot for the new item.
      if (Common.freeSlots(player) <= 0 && kits > 1) {
        player.sendMessage(Common.message("full"));
        return;
      }
      Common.take(player, Common.itemIds.rogueKit, 1);
      Common.give(player, kit.id, 1);
      player.sendMessage(`You make a ${kit.label.toLowerCase()}.`);
    }]));
  return true;
}

function itemAction(event) {
  const definition = Common.core().CacheDefinitions.getItem(event.itemId);
  const option = String(event.option ?? definition?.inventoryActions?.[event.clickType - 1] ?? "").toLowerCase();
  if (event.itemId === Common.itemIds.rogueCrate && option === "search") {
    event.handled = openCrate(event) === true;
    return;
  }
  if (event.itemId === Common.itemIds.rogueKit && option === "build") {
    event.handled = buildKit(event) === true;
  }
}

function attach(api) {
  api.persistAttribute(PIECES_ATTRIBUTE, 0);
  api.onItemAction(itemAction);
  api.onCustomEvent("player:input", interrupt);
  api.onPlayerLogout?.(retire);
  api.onServerShutdown?.(shutdown);
}

module.exports = { attach, openCrate, buildKit, PIECES_ATTRIBUTE };
