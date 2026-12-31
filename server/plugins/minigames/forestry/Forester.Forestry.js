"use strict";

/** Friendly Forester: the native reward shop and one-way Ultimate Ironman log storage.
 * https://oldschool.runescape.wiki/w/Friendly_Forester / Forestry_Shop.
 * Stock, prices and currencies come from the cache's omnishop DB rows, not a second catalogue.
 */
const Common = require("./Common.Forestry");
const { gone } = require("../../world/ScopedTalks");

const offers = new Map();
const amounts = new WeakSet();
const checkMounts = new WeakSet();
const CHATBOX_TARGET = (162 << 16) | 568;

const MET_ATTRIBUTE = "forestry:met-forester";
const LOGS_ATTRIBUTE = "forestry:shop-logs";
const FORESTER_IDS = new Set([12119, 11427, 6724]);
const SHOP = "forestry_shop";
const UIM_SHOP = "forestry_shop_uim";
const LOG_INVENTORY = 815;
const MAX_AMOUNT = 2147483647;
const SERVICE_RANGE = 3;
const SHOP_DESCRIPTION_PARAM = 1784;
const INTRO = "when-spoken-to-for-the-first-time";
let currencies;

const isForester = (event) => FORESTER_IDS.has(event.npcId ?? event.target?.getId?.());
const isShop = (name) => name === SHOP || name === UIM_SHOP;

function isUltimate(player) {
  const query = { player, mode: "none" };
  Common.api.emitCustomEvent("ironman:mode", query);
  return query.mode === "ultimate";
}

/** Only the nine logs actually charged by this shop, with their native noted/unnoted objs. */
function logCurrencies() {
  if (currencies) return currencies;
  const cache = Common.core.CacheDefinitions;
  const table = cache.getDbTableId("omnishop_currency_data");
  const obj = cache.getDbColumn(table, "omnishop_currency_obj");
  const stock = cache.getDbRow(cache.getDbRowId(SHOP));
  const stockColumn = cache.getDbColumn(stock.tableId, "omnishop_shop_stock");
  const costColumn = cache.getDbColumn(cache.getDbTableId("omnishop_stock_data"), "omnishop_stock_cost");
  const charged = new Set(stock.column(stockColumn).flatMap((id) =>
    cache.getDbRow(Number(id)).column(costColumn).filter((_, index) => index % 2 === 0).map(Number)));
  currencies = cache.getDbTableRows(table)
    .filter((row) => charged.has(row.id) && cache.getDbRowName(row.id).startsWith("forestry_shop_currency_log_"))
    .map((row) => ({ currency: row.id, note: Number(row.column(obj)[0]), log: Number(row.column(obj)[1]) }));
  return currencies;
}

function stored(player, log) {
  const logs = player.getAttribute(LOGS_ATTRIBUTE);
  if (logs === undefined) return 0;
  if (!logs || typeof logs !== "object" || Array.isArray(logs)) return null;
  if (!Object.hasOwn(logs, log)) return 0;
  const raw = logs[log];
  // Old saves can hold decimal strings. Never let + concatenate a deposit or a shop balance.
  const count = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
  return Number.isInteger(count) && count >= 0 && count <= MAX_AMOUNT ? count : null;
}

function setStored(player, log, amount) {
  player.setAttribute(LOGS_ATTRIBUTE, { ...(player.getAttribute(LOGS_ATTRIBUTE) ?? {}), [log]: amount });
}

function sendLogs(player) {
  const logs = logCurrencies();
  player.getPacketSender().sendInventory(LOG_INVENTORY, logs.length,
    logs.map(({ log }) => ({ id: log, amount: stored(player, log) ?? 0 })));
}

function login({ player }) {
  player.getPacketSender().sendVarbit(Common.core.CacheDefinitions.getVarbitId("forestry_forester_met"),
    player.getAttribute(MET_ATTRIBUTE) === true ? 1 : 0);
  sendLogs(player);
}

function trade({ player }) {
  sendLogs(player);
  Common.api.emitCustomEvent("omnishop:open", { player, shop: isUltimate(player) ? UIM_SHOP : SHOP });
}

function variant(event) {
  if (isForester(event)) return event.player.getAttribute(MET_ATTRIBUTE) === true ? "standard-dialogue" : INTRO;
}

function condition(event) {
  if (!isForester(event)) return undefined;
  const { player, stepId, npc } = event;
  // The Wiki's other introduction is for the Forester at Nemus Retreat (1352, 3298).
  if (stepId === "30B9Z6" || stepId === "nhRAZq") {
    const location = npc.getLocation();
    const atNemus = location.getZ() === 0 && Math.max(Math.abs(location.getX() - 1352), Math.abs(location.getY() - 3298)) <= SERVICE_RANGE;
    return stepId === "30B9Z6" ? atNemus : !atNemus;
  }
  if (stepId === "Vl2LET" || stepId === "EePSne") {
    const enough = player.getSkillManager().getMaxLevel(Common.core.Skill.WOODCUTTING) >= 15;
    return stepId === "EePSne" ? enough : !enough;
  }
}

function met(event) {
  if (!isForester(event) || !["30B9Z6", "nhRAZq"].includes(event.stepId)) return;
  event.player.setAttribute(MET_ATTRIBUTE, true);
  event.player.getPacketSender().sendVarbit(Common.core.CacheDefinitions.getVarbitId("forestry_forester_met"), 1);
}

function openFromDialogue(event) {
  // osrsreboxed-db exports the Forestry Shop as a named shop (open_shop); it is a native
  // interface here, not a ShopDefinition, so the dialogue runtime hands the step on.
  if (!isForester(event) || event.action !== "open_shop" || event.target !== "Forestry Shop") return;
  event.handled = true;
  event.end = true;
  const { player } = event;
  const at = player.getLocation().clone();
  // The transcript closes its chatbox after this handler; do not overwrite a newer interaction.
  Common.later(1, () => {
    if (player.isRegistered() && player.getLocation().equals(at) && player.getInterfaceId() === -1
        && !player.getDialogueManager().getCurrent()) trade({ player });
  });
}

function describe(event) {
  if (!isShop(event.shop)) return;
  const cache = Common.core.CacheDefinitions;
  const row = cache.getDbRow(cache.getDbRowId(event.stock));
  const item = row.int(cache.getDbColumn(row.tableId, "omnishop_stock_obj"), -1);
  event.description = cache.getItem(item)?.params?.get(SHOP_DESCRIPTION_PARAM)
    ?? Common.core.ItemDefinition.forId(item).getExamine();
}

function canBuy(event) {
  if (!isShop(event.shop)) return;
  if ((event.shop === UIM_SHOP) !== isUltimate(event.player)) {
    event.cancel = true;
  } else if (!Common.core.WorldDefinition.isMembersWorld() && Common.core.CacheDefinitions.getItem(event.itemId).isMembers) {
    event.cancel = true;
    event.player.sendMessage("You need to be on a members' world to buy that.");
  }
}

function canSell(event) {
  if (!isShop(event.shop)) return;
  if ((event.shop === UIM_SHOP) !== isUltimate(event.player)
      || (isUltimate(event.player) && event.stock === "forestry_shop_stock_27")) event.cancel = true;
}

/** UIMs may spend stored logs or notes carried in the inventory; storage is spent first. */
function currency(event) {
  if (event.shop !== UIM_SHOP || !isUltimate(event.player)) return;
  const entry = logCurrencies().find((log) => log.currency === event.currency);
  if (!entry) return;
  const { player } = event;
  const inventory = player.getInventory();
  const saved = stored(player, entry.log);
  if (saved === null) {
    // Claim the wallet with no funds so Omnishop cannot fall back to spending notes.
    event.balance = 0;
    event.set = () => {};
    return;
  }
  event.balance = saved + inventory.getAmount(entry.note);
  event.inventoryCost = (amount) => Math.max(0, amount - saved);
  event.set = (balance) => {
    const spend = event.balance - balance;
    const fromStore = Math.min(saved, spend);
    setStored(player, entry.log, saved - fromStore);
    if (spend > fromStore) inventory.delete(entry.note, spend - fromStore);
    inventory.refreshItems();
    sendLogs(player);
  };
}

/**
 * Anima-infused bark pays from the inventory and then from a carried or worn Forestry kit
 * ("storage:amount" / "storage:take"), since event bark goes straight into the kit. Ours: neither
 * the Wiki nor a capture shows the shop spending kit bark.
 */
function barkCurrency(event) {
  if (!isShop(event.shop) || event.itemId !== Common.data.items.bark || typeof event.set === "function") return;
  const { player } = event;
  const inventory = player.getInventory();
  const query = { player, itemId: event.itemId, amount: inventory.getAmount(event.itemId) };
  Common.api.emitCustomEvent("storage:amount", query);
  event.balance = query.amount;
  event.inventoryCost = (amount) => Math.min(amount, inventory.getAmount(event.itemId));
  // A refund is paid into the inventory, so a sale must have room for it.
  event.refundItemId = event.itemId;
  event.set = (balance) => {
    if (balance > event.balance) inventory.adds(event.itemId, balance - event.balance);
    const spend = Math.max(0, event.balance - balance);
    const fromInventory = Math.min(spend, inventory.getAmount(event.itemId));
    if (fromInventory > 0) inventory.delete(event.itemId, fromInventory);
    if (spend > fromInventory) Common.api.emitCustomEvent("storage:take", { player, itemId: event.itemId, amount: spend - fromInventory, taken: 0 });
    inventory.refreshItems();
  };
}

function inReach(player, npc) {
  return !gone(player) && !player.isLeavingWorld?.() && !Common.core.Server?.isShuttingDown()
    && npc.isRegistered() && isUltimate(player)
    && player.getPrivateArea() === npc.getPrivateArea()
    && player.getLocation().getZ() === npc.getLocation().getZ()
    && Common.distance(player.getLocation(), npc.getLocation()) <= SERVICE_RANGE;
}

// Keep the actual stacks offered, including the unnoted log used on the NPC. The
// amount option spends only unnoted logs (Friendly Forester, oldid 15384075).
// As before, using a note selects its type and leaves that note untouched.
function offeredLogs(player, only = null) {
  const slots = [];
  for (const [slot, item] of player.getInventory().getItems().entries()) {
    const id = item?.getId();
    if (!(id > 0)) continue;
    const entry = only ? (id === only.log ? only : null)
      : logCurrencies().find(({ log, note }) => id === log || id === note);
    if (entry) slots.push({ slot, item, id, amount: item.getAmount(), log: entry.log });
  }
  return slots;
}

function unchanged(inventory, { slot, item, id, amount }) {
  return inventory.getItems()[slot] === item && item.getId() === id && item.getAmount() === amount;
}

function deposit(player, slots, requested = Infinity) {
  const inventory = player.getInventory();
  if (!slots.every((stack) => unchanged(inventory, stack))) return;
  let changed = false;
  for (const { log, slot, amount } of slots) {
    const saved = stored(player, log);
    if (saved === null) continue;
    const count = Math.min(requested, amount, MAX_AMOUNT - saved);
    if (count <= 0) continue;
    inventory.deleteAtSlot(slot, count, false);
    setStored(player, log, saved + count);
    changed = true;
    requested -= count;
    if (requested === 0) break;
  }
  if (!changed) return;
  inventory.refreshItems();
  sendLogs(player);
  Common.api.emitCustomEvent("persistence:save", { player, reason: "forestry-log-storage" });
}

function checkLogs(player, npc) {
  if (!inReach(player, npc)) return;
  const lines = logCurrencies().map(({ log }) => `${Common.core.ItemDefinition.forId(log).getName()}: ${stored(player, log)?.toLocaleString("en-GB") ?? "-"}`);
  const { DialogueChainBuilder, StatementDialogue } = Common.core;
  // Play redisplays the same page on a new mount. Remember each presentation.
  class CheckPage extends StatementDialogue {
    send(viewer) {
      super.send(viewer);
      const mount = viewer.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET);
      if (mount?.groupId === 229) checkMounts.add(mount);
    }
  }
  const builder = new DialogueChainBuilder();
  for (let index = 0; index < lines.length; index += 3) {
    builder.add(new CheckPage(index / 3, lines.slice(index, index + 3).join("<br>")));
  }
  player.getDialogueManager().startDialogues(builder);
}

// A permanent deposit belongs to one visit, even if a move or teleport ends
// back on the same tile. MultiChatboxPrompt itself owns queued menu replies.
function current(offer) {
  const { player, npc, action } = offer;
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  return offers.get(player) === offer && inReach(player, npc)
    && player.getPrivateArea() === offer.area && player.getLocation().equals(offer.at)
    && player.getTeleportSerial?.() === offer.serial && player.getTeleportStarts?.() === offer.starts
    && player.getForceMovementGeneration?.() === offer.force
    && movement.getBlockMovementGeneration?.() === offer.block
    && movement.getLastMoveCycle?.() === offer.moved
    && player.getInterfaceId() < 0 && player.getInterfaceOpens?.() === offer.interfaces
    && sender.getInterruptibleInterfaceOpens?.() === offer.opens
    && (action ? player.getEnteredAmountAction() === action && !player.getEnteredSyntaxAction()
      : sender.getChatboxOwner() === offer && !sender.hasInputPrompt());
}

function retire({ player }) {
  const offer = offers.get(player);
  if (!offer) return;
  offers.delete(player);
  const sender = player.getPacketSender();
  if (offer.action) {
    if (player.getEnteredAmountAction() !== offer.action) return;
    if (player.getEnteredSyntaxAction() || sender.getInterruptibleInterfaceOpens() !== offer.opens) {
      player.setEnteredAmountAction(null);
    } else sender.abortInputPrompt();
  } else if (sender.getChatboxOwner() === offer) {
    Common.core.MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(offer, offer.mount);
  }
}

function shutdown() {
  for (const player of offers.keys()) retire({ player });
}

function take(offer) {
  if (offers.get(offer.player) !== offer) return false;
  if (!current(offer)) {
    retire(offer);
    return false;
  }
  offers.delete(offer.player);
  return true;
}

function begin(player, npc, show) {
  retire({ player });
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  const offer = {
    player, npc, at: player.getLocation().clone(), area: player.getPrivateArea(),
    serial: player.getTeleportSerial?.(), starts: player.getTeleportStarts?.(),
    force: player.getForceMovementGeneration?.(), block: movement.getBlockMovementGeneration?.(),
    moved: movement.getLastMoveCycle?.(), interfaces: player.getInterfaceOpens?.(),
  };
  if (!show(offer)) return;
  offer.opens = sender.getInterruptibleInterfaceOpens();
  offers.set(player, offer);
  Common.every(() => {
    if (offers.get(player) !== offer) return false;
    // Selection removes the prompt before take() runs. Only the watch checks expiry.
    if (current(offer) && (offer.action || Common.core.MultiChatboxPrompt.getPending(player))) return true;
    retire(offer);
    return false;
  });
}

function beforeInput(input) {
  const { player, packet, clickedAmount, clickedMount } = input;
  if (checkMounts.has(clickedMount) && (packet.type === "dialogue_continue" || packet.type === "widget_action")) {
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    if (group === 229 && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET)) {
      input.handled = true;
      return;
    }
  }
  const offer = offers.get(player);
  if (!offer && packet.type !== "dialogue_amount") return;
  if (packet.type === "dialogue_amount" && "clickedAmount" in input) {
    const active = player.getEnteredAmountAction?.();
    if (clickedAmount !== active && (amounts.has(clickedAmount) || amounts.has(active))) input.handled = true;
  }
  if (offer && (!current(offer) || packet.type === "move" || packet.type === "movement_input")) retire(offer);
}

function ask(player, npc, title, options) {
  begin(player, npc, (offer) => {
    const sender = player.getPacketSender();
    const shown = sender.withChatboxOwner(offer, () =>
      Common.core.MultiChatboxPrompt.showPrompt("Forestry", player, title, options, () => take(offer)));
    if (shown) offer.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    return shown;
  });
}

/** Wiki documents Check and Deposit-all. The warning's wording is ours. */
function storage({ player, npc }) {
  if (!inReach(player, npc)) return false;
  ask(player, npc, "Forestry log storage", [
    "Check stored logs", () => checkLogs(player, npc),
    "Deposit all logs", () => {
      const slots = offeredLogs(player);
      ask(player, npc, "Deposits are permanent. Store all logs?", [
        "Yes, deposit all logs", () => deposit(player, slots),
        "No", () => {},
      ]);
    },
  ]);
}

function useLog(event) {
  const { player, target: npc, slot, item, itemId: id } = event;
  if (!isForester(event) || !inReach(player, npc)) return;
  const entry = logCurrencies().find(({ log, note }) => log === id || note === id);
  if (!entry || !item || player.getInventory().getItems()[slot] !== item || item.getId() !== id) return;
  event.handled = true;
  const source = { slot, item, id, amount: item.getAmount() };
  const slots = offeredLogs(player, entry);
  const index = slots.findIndex((stack) => stack.slot === slot);
  if (index > 0) slots.unshift(...slots.splice(index, 1));
  begin(player, npc, (offer) => {
    offer.action = { execute(amount) {
      if (!take(offer)) return;
      player.setEnteredAmountAction(null);
      if (Number.isSafeInteger(amount) && amount > 0 && unchanged(player.getInventory(), source)) {
        deposit(player, slots, amount);
      }
    } };
    amounts.add(offer.action);
    player.setEnteredAmountAction(offer.action);
    player.getPacketSender().sendEnterAmountPrompt("How many logs? Deposited logs cannot be withdrawn.");
    return true;
  });
}

function attachForester(api) {
  api.persistAttribute(MET_ATTRIBUTE, false);
  api.persistAttribute(LOGS_ATTRIBUTE, {});
  api.onPlayerLogin(login);
  api.onNpcInteraction("Friendly Forester", { Trade: trade, "Log-storage": storage });
  api.onNpcDialogueVariant(variant);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:condition", met);
  api.onCustomEvent("npc-dialogue:action", openFromDialogue);
  api.onCustomEvent("omnishop:currency", currency);
  api.onCustomEvent("omnishop:currency", barkCurrency);
  api.onCustomEvent("omnishop:describe", describe);
  api.onCustomEvent("omnishop:can-buy", canBuy);
  api.onCustomEvent("omnishop:can-sell", canSell);
  api.onItemOnNpc(useLog);
  api.onCustomEvent("player:input", beforeInput);
  api.onCustomEvent("gameframe:ready", retire);
  api.onPlayerLogout(retire);
  api.onServerShutdown?.(shutdown);
}

module.exports = { attachForester };
