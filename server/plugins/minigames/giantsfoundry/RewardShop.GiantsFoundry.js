"use strict";

/**
 * Kovac's reward shop (interface 753), paid for in Foundry Reputation (varp 3436).
 *
 * The stock is the cache's: enum 4379 lists each entry's struct, with its item (param 1636) or
 * mould (1637) and its cost (1638). The interface draws itself from those and the varps
 * (script 6083); the server keeps the selection (varp 3435), the filter (varbit 13915), the
 * points and the bought moulds' varbits right.
 *
 * rsprox captures (recording 96):
 * - Shop (op5) opens 753 after toplevel_mainmodal_open, sets OP1-4 on the list (0-312) and OP1
 *   on the filter dropdown (0-12), with reward_shop_init.
 * - A list entry is 13 components: op1 on sub s selects entry s / 13 + 1 (varp 3435). For
 *   items, op2-op4 buy 1, 5 or 10 straight away.
 * - Buy (753:15) buys the selected entry. An item: varp 3436 drops, "Kovac hands you your
 *   reward." and synth 2114. A mould: its unlock varbit is set, the selection clears, varp
 *   3436 drops, "Kovac hands you a mould, which you add to the library of moulds you already
 *   have stored here." and synth 2114.
 * - Short of reputation: "You do not have enough Foundry Reputation to buy that." (synth 2277).
 * - A filter option is component 1 + 2i of the dropdown: it sets varbit 13915 to i and clears
 *   the selection (script 6085).
 */

const Shared = require("./Shared.GiantsFoundry");
const Mould = require("./Mould.GiantsFoundry");

const STOCK_ENUM = 4379;
const PARAM = { ITEM: 1636, MOULD: 1637, COST: 1638, PARENT_ENUM: 1628 };
const MOULD_TABS = new Map([[4373, 0], [4374, 1], [4375, 2]]);
const COMPONENT = { BUY: 15, LIST: 22, DROPDOWN: 25 };
const LIST_PER_ENTRY = 13;
const LIST_LAST = 312;
const DROPDOWN_LAST = 12;
const IF_EVENT_OP1 = 1 << 1;
const IF_EVENT_OP1_TO_OP4 = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4);
const SCRIPT_MAINMODAL_OPEN = 2524;
const SCRIPT_SHOP_INIT = 6082;
const SCRIPT_SHOP_SETUP = 6083;
const SOUND_BOUGHT = 2114;
const SOUND_REFUSED = 2277;
/** Buy 1, 5 and 10 are list ops 2-4. */
const QUANTITY_BY_OP = new Map([[2, 1], [3, 5], [4, 10]]);
const DWARF_CANNON = "dwarf_cannon";
const DOUBLE_AMMO_MOULD = 27012;

const MESSAGE = {
  ITEM: "Kovac hands you your reward.",
  MOULD: "Kovac hands you a mould, which you add to the library of moulds you already have stored here.",
  TOO_POOR: "You do not have enough Foundry Reputation to buy that.",
  /** Not captured. */
  NO_SPACE: "You don't have enough inventory space for that.",
  NEEDS_CANNON: "You need to complete Dwarf Cannon to use the double ammo mould.",
};

let stock = null;

/** The shop's entries by list index (1-24). */
function entries() {
  if (stock) return stock;
  const { CacheDefinitions } = Shared.core();
  stock = new Map();
  for (const [index, structId] of CacheDefinitions.getEnumValues(STOCK_ENUM)) {
    const params = CacheDefinitions.getStructParams(Number(structId));
    const mouldStruct = Number(params.get(PARAM.MOULD)) || 0;
    const entry = {
      index: Number(index),
      itemId: Number(params.get(PARAM.ITEM)) || -1,
      cost: Number(params.get(PARAM.COST)) || 0,
      mould: null,
    };
    if (mouldStruct > 0) {
      const parent = Number(CacheDefinitions.getStructParams(mouldStruct).get(PARAM.PARENT_ENUM));
      const tab = MOULD_TABS.get(parent);
      if (tab !== undefined) entry.mould = { struct: mouldStruct, tab, varbit: Mould.unlockVarbit(tab, mouldStruct) };
    }
    stock.set(entry.index, entry);
  }
  return stock;
}

const { taken } = require("../../world/Landing");
const MAIN = (161 << 16) | 16;
const BUSY = 12393;
const SPELLBOOK = 218, EMOTES = 216;
const shops = new Map();
const CHATBOX = (162 << 16) | 568;
const offers = new WeakSet();
let keypads = new WeakMap();

// A dialogue finishes closing after open_shop. Keep that request only until the
// Foundry processes this turn, so it cannot open over a replacement window.
function snapshot(player) {
  const sender = player.getPacketSender();
  return {
    tile: player.getLocation().clone(), serial: player.getTeleportSerial(), starts: player.getTeleportStarts(),
    movement: player.getMovementQueue().getBlockMovementGeneration(), opens: player.getInterfaceOpens(),
    windows: sender.getInterruptibleInterfaceOpens(), writes: sender.getBusyWrites(),
  };
}

function present(player, shop) {
  const sender = player.getPacketSender(), queue = player.getMovementQueue();
  return player.isRegistered() && !player.isLeavingWorld() && !taken(player) && !player.getForceMovement()
    && !player.getUpdateFlag().flagged(Shared.core().Flag.FORCED_MOVEMENT)
    && !queue.isMovementBlocked() && !queue.size() && queue.getBlockMovementGeneration() === shop.movement
    && player.getTeleportSerial() === shop.serial && player.getTeleportStarts() === shop.starts
    && shop.tile.equals(player.getLocation()) && Shared.inRoom(shop.tile)
    && player.getInterfaceOpens() === shop.opens && sender.getInterruptibleInterfaceOpens() === shop.windows
    && sender.getBusyWrites() === shop.writes && !sender.hasInputPrompt()
    && sender.getChatboxGroupId() < 0 && !player.getDialogueManager().isActive()
    && questComplete(player, Shared.QUEST_KEY);
}

function retire({ player }) {
  keypads.delete(player);
  const shop = shops.get(player);
  if (!shop) return;
  shops.delete(player);
  if (shop.pending) return;
  const sender = player.getPacketSender();
  if (shop.busy && sender.getBusyWrites() === shop.writes) sender.sendVarbit(BUSY, 0);
  if (shop.mount) sender.closeSubInterfaceMount(shop.mount);
  if (player.getInterfaceId() === Shared.INTERFACE.REWARD_SHOP && player.getInterfaceOpens() === shop.opens
      && !sender.getSubInterfaceAt(MAIN)) player.setInterfaceId(-1);
}

function closed({ player, interfaceId }) {
  if (interfaceId === Shared.INTERFACE.REWARD_SHOP) retire({ player });
}

function shutdown() {
  keypads = new WeakMap();
  for (const player of shops.keys()) retire({ player });
}

function current(player) {
  const shop = shops.get(player);
  if (!shop || shop.pending) return false;
  const sender = player.getPacketSender();
  if (!present(player, shop) || player.getInterfaceId() !== Shared.INTERFACE.REWARD_SHOP
      || sender.getSubInterfaceAt(MAIN) !== shop.mount) {
    retire({ player });
    return false;
  }
  // Direct Shop raises busy one tick after opening. Only release our own write.
  if (!shop.busy && Shared.tick() !== shop.opened && !sender.getVarbit(BUSY)) {
    sender.sendVarbit(BUSY, 1);
    shop.writes = sender.getBusyWrites();
    shop.busy = true;
  }
  return true;
}

// Record only the final shop offer shown in the room. A queued Continue
// carries this mount even after a different NPC takes over the chatbox.
function rememberOffer(player) {
  const sender = player.getPacketSender();
  if (sender.getChatboxGroupId() !== 231) return;
  const line = player.getDialogueManager().getCurrent();
  if (line?.getText?.() !== "Here's what Kovac have."
      || ![Shared.NPC.KOVAC, Shared.NPC.KOVAC_MULTI].includes(line.getNpcId?.())) return;
  const mount = sender.getSubInterfaceAt(CHATBOX);
  if (mount) offers.add(mount);
}

function tick(player) {
  rememberOffer(player);
  const shop = shops.get(player);
  if (!shop?.pending) return current(player);
  shops.delete(player);
  if (present(player, shop) && player.getInterfaceId() < 0) guardedOpen(player, true);
}

function input(event) {
  const { player, packet, clickedMount } = event;
  const finalReply = (packet.type === "dialogue_continue" && packet.widgetId === ((231 << 16) | 5))
    || (packet.type === "widget_action" && packet.groupId === 231 && packet.childId === 5);
  if (finalReply
      && offers.has(clickedMount) && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX)) {
    event.handled = true;
    return;
  }
  if (!shops.has(player)) return;
  if (["move", "emote", "inventory_action", "dialogue_amount", "dialogue_input", "interface_close"].includes(packet.type)
      || (packet.type === "widget_action" && [SPELLBOOK, EMOTES].includes(packet.groupId))
      || (packet.type === "movement_input" && packet.active)) retire({ player });
  else current(player);
}

function clicked(event) {
  const shop = shops.get(event.player);
  return shop && (event.clickedMount === undefined || event.clickedMount === (shop.mount ?? null))
    && current(event.player);
}

function open(player, fromTalk = false) {
  retire({ player });
  const sender = player.getPacketSender();
  const group = Shared.INTERFACE.REWARD_SHOP;
  const vars = Shared.stateOf(player).vars;
  const raw = vars[Shared.VARBIT.SHOP_FILTER];
  const valid = typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 5;
  if (!valid) delete vars[Shared.VARBIT.SHOP_FILTER]; // Shared.set converts the previous value to a number.
  Shared.set(player, Shared.VARBIT.SHOP_FILTER, valid ? raw : 0);
  sender.sendConfig(Shared.VARP.SHOP_SELECTED, 0);
  sender.sendConfig(Shared.VARP.REPUTATION, balance(player));
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -3]);
  sender.sendInterface(group);
  sender.sendClientScript(SCRIPT_SHOP_INIT);
  const shop = { ...snapshot(player), mount: sender.getSubInterfaceAt(MAIN), opened: fromTalk ? null : Shared.tick() };
  shops.set(player, shop);
  if (fromTalk) current(player);
  sender.sendInterfaceFlagsRange((group << 16) | COMPONENT.LIST, 0, LIST_LAST, IF_EVENT_OP1_TO_OP4);
  sender.sendInterfaceFlagsRange((group << 16) | COMPONENT.DROPDOWN, 0, DROPDOWN_LAST, IF_EVENT_OP1);
}

function guardedOpen(player, fromTalk) {
  retire({ player });
  const pin = { player, feature: "giants-foundry", resume };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  if (!pin.locked) return open(player, fromTalk);

  // The keypad itself counts as an opening. Its close must leave the same
  // player, location and generations in place until the PIN callback runs.
  const keypad = snapshot(player);
  keypads.set(player, keypad);
  function resume() {
    if (keypads.get(player) !== keypad) return;
    keypads.delete(player);
    if (player.getInterfaceId() < 0 && present(player, keypad)) open(player, fromTalk);
  }
}

function openShop({ player }) {
  if (!present(player, snapshot(player))) return false;
  guardedOpen(player, false);
  return true;
}

/**
 * Talk-to's "I'd like to buy something." ends in the transcript's open_shop. The conversation
 * closes its chatbox after this handler, so the room opens the shop after that close.
 */
function openFromDialogue(request) {
  if (request.action !== "open_shop" || request.target !== "Giants' Foundry Reward Shop") return;
  request.handled = true;
  request.end = true;
  const { player } = request;
  retire({ player });
  shops.set(player, { ...snapshot(player), pending: true });
}

function selected(player) {
  return player.getPacketSender().getVarp?.(Shared.VARP.SHOP_SELECTED) ?? 0;
}

function refuse(player, message) {
  Shared.sound(player, SOUND_REFUSED);
  player.sendMessage(message);
}

// setReputation writes non-negative signed integers. Never turn a malformed
// balance into spending power, or rewrite it just for opening the shop.
function balance(player) {
  const value = player.getAttribute(Shared.REPUTATION_ATTRIBUTE);
  return Number.isInteger(value) && value >= 0 && value <= 0x7fffffff ? value : 0;
}

function canAfford(player, cost) {
  if (balance(player) >= cost) return true;
  refuse(player, MESSAGE.TOO_POOR);
  return false;
}

function buyMould(player, entry) {
  const state = Shared.stateOf(player), vars = state.vars;
  const key = entry.mould.varbit;
  if (key == null || Array.isArray(state) || Array.isArray(vars) || (Object.hasOwn(vars, key) && vars[key] !== 0)) return;
  if (!canAfford(player, entry.cost)) return;
  Shared.set(player, entry.mould.varbit, 1);
  player.getPacketSender().sendConfig(Shared.VARP.SHOP_SELECTED, 0);
  Shared.setReputation(player, balance(player) - entry.cost);
  Shared.api().emitCustomEvent("persistence:save", { player, reason: "reward-shop" });
  player.sendMessage(MESSAGE.MOULD);
  Shared.sound(player, SOUND_BOUGHT);
  player.getPacketSender().sendClientScript(SCRIPT_SHOP_SETUP, 1);
}

function questComplete(player, key) {
  const request = { player, key, complete: false };
  Shared.api().emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function buyItem(player, entry, quantity) {
  const { Item } = Shared.core();
  if (entry.itemId === DOUBLE_AMMO_MOULD && !questComplete(player, DWARF_CANNON)) {
    refuse(player, MESSAGE.NEEDS_CANNON);
    return;
  }
  const cost = entry.cost * quantity;
  if (!canAfford(player, cost)) return;
  const inventory = player.getInventory();
  const reward = new Item(entry.itemId, quantity);
  if (inventory.getAddableAmount(reward) !== quantity) {
    refuse(player, MESSAGE.NO_SPACE);
    return;
  }
  const points = balance(player), before = inventory.getAmount(entry.itemId);
  Shared.setReputation(player, points - cost);
  inventory.add(reward);
  const received = inventory.getAmount(entry.itemId) - before;
  if (received !== quantity) {
    if (received > 0) inventory.delete(entry.itemId, received);
    Shared.setReputation(player, points);
    return;
  }
  Shared.api().emitCustomEvent("persistence:save", { player, reason: "reward-shop" });
  player.sendMessage(MESSAGE.ITEM);
  Shared.sound(player, SOUND_BOUGHT);
  Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId: entry.itemId, amount: quantity });
}

function buy(player, index, quantity) {
  const entry = entries().get(index);
  if (!entry || entry.cost <= 0 || ![1, 5, 10].includes(quantity)) return;
  if (entry.mould) buyMould(player, entry);
  else if (entry.itemId > 0) buyItem(player, entry, quantity);
}

function clickList(event) {
  if (!clicked(event)) return;
  const { player, slot, action } = event;
  if (!Number.isInteger(slot) || slot < 0 || slot % LIST_PER_ENTRY !== 0) return;
  const index = slot / LIST_PER_ENTRY + 1;
  const entry = entries().get(index);
  if (!entry) return;
  const quantity = QUANTITY_BY_OP.get(action);
  if (quantity) {
    if (!entry.mould || quantity === 1) buy(player, index, quantity);
    return;
  }
  if (action === 1) player.getPacketSender().sendConfig(Shared.VARP.SHOP_SELECTED, index);
}

function clickBuy(event) {
  if (!clicked(event)) return;
  const { player } = event;
  if (event.action === 1) buy(player, selected(player), 1);
}

function clickFilter(event) {
  if (!clicked(event)) return;
  const { player, slot } = event;
  if (event.action !== 1 || !Number.isInteger(slot) || slot < 1 || slot > DROPDOWN_LAST || slot % 2 !== 1) return;
  const filter = (slot - 1) / 2;
  Shared.set(player, Shared.VARBIT.SHOP_FILTER, filter);
  player.getPacketSender().sendConfig(Shared.VARP.SHOP_SELECTED, 0);
}

module.exports = function attachRewardShop(api) {
  const group = Shared.INTERFACE.REWARD_SHOP << 16;
  Shared.onTick(tick);
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("player:interaction-cleared", retire);
  api.onCustomEvent("giants-foundry:leave", retire);
  api.onPlayerLogout(retire);
  api.onServerShutdown(shutdown);
  api.onNpcInteraction(Shared.NPC.KOVAC_NAME, { Shop: openShop });
  api.onCustomEvent("npc-dialogue:action", openFromDialogue);
  api.onInterfaceActionButton(group | COMPONENT.LIST, clickList);
  api.onInterfaceActionButton(group | COMPONENT.BUY, clickBuy);
  api.onInterfaceActionButton(group | COMPONENT.DROPDOWN, clickFilter);
};

Object.assign(module.exports, { entries, buy, open, MESSAGE });
