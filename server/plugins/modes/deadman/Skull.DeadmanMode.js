"use strict";

/**
 * The Deadman's skull and its Skull Store (Wiki: Deadman's skull, Deadman: Annihilation/Skull shop and /Points; docs/deadman-sigils.md).
 * Skull Points are a saved balance (varps deadman_skull_points: earned, deadman_skull_points_used: spent, as the client's currency
 * redraw reads them). The skull (33065, untradeable, unbankable) opens the cache's omnishop `deadman_skull_shop` with Shop, buys sigils
 * at the cache's prices, and sells a duplicate sigil back at its price when it is used on the skull or sold on the shop's side panel.
 * The skull is restored at login when the player holds none. Loaded on Deadman: Annihilation only (data/iterations.json).
 *
 * Events: "deadman:skull-points" { player, amount, source } adds points (the sources: levelling, clue caskets, the collection log...);
 * "deadman:skull-points-balance" { player, balance } and "deadman:grant-starter-sigil" { player, itemId } (the free starting sigil,
 * which sells back for nothing).
 */
const Sigils = require("../../items/sigils/Common.Sigils");

const SKULL = 33065;
const SHOP = "deadman_skull_shop";
const CURRENCY = "omnishop_currency_deadman_skull_points";
const EARNED = "deadman:skull-points-earned";
const SPENT = "deadman:skull-points-spent";
const FREE = "deadman:free-sigils";
const MAX = 0x7fffffff;
/** The shop rows this build does not deliver: a quest lamp's rubbing and the Ruinous Powers book's swap are separate content. */
const UNAVAILABLE = /^deadman_skull_shop_(quest_lamp_|sigil_of_ruinous_prayer_book)/;

let api;
let core;

const int = (value) => (Number.isInteger(value) && value >= 0 && value <= MAX ? value : 0);
const earned = (player) => int(player.getAttribute(EARNED));
const spent = (player) => int(player.getAttribute(SPENT));
const balance = (player) => Math.max(0, earned(player) - spent(player));

function sync(player) {
  const sender = player.getPacketSender();
  const { CacheDefinitions } = core;
  sender.sendConfig(CacheDefinitions.getVarpId("deadman_skull_points"), earned(player));
  sender.sendConfig(CacheDefinitions.getVarpId("deadman_skull_points_used"), spent(player));
}

/** Adds points; the earned total never passes the 31-bit varp. Returns what was added. */
function award(player, amount) {
  const add = Math.min(Math.floor(Number(amount)), MAX - earned(player));
  if (!(add > 0)) return 0;
  player.setAttribute(EARNED, earned(player) + add);
  sync(player);
  return add;
}

/** Points back to the balance: they undo what was spent first, and anything beyond that is new earnings. */
function refund(player, amount) {
  const back = Math.min(amount, spent(player));
  player.setAttribute(SPENT, spent(player) - back);
  if (amount > back) player.setAttribute(EARNED, Math.min(MAX, earned(player) + amount - back));
  sync(player);
}

function owns(player) {
  return core.Bank.owns(player, SKULL);
}

function login({ player }) {
  sync(player);
  if (owns(player)) return;
  if (player.getInventory().isFull()) player.sendMessage("You need a free inventory slot for your Deadman's skull; log in again with one.");
  else player.getInventory().add(new core.Item(SKULL, 1), true);
}

/** Wiki (Deadman's skull): it cannot be banked. */
function refuseBanking(event) {
  if (event.item?.getId?.() !== SKULL) return;
  event.allow = false;
  if (!event.quiet) event.player?.sendMessage?.("You can't bank that.");
}

function open(player) {
  sync(player);
  api.emitCustomEvent("omnishop:open", { player, shop: SHOP, handled: false });
}

function currency(request) {
  if (request.shop !== SHOP || core.CacheDefinitions.getDbRowName(request.currency) !== CURRENCY) return;
  const { player } = request;
  request.balance = balance(player);
  request.set = (value) => {
    // The shop sets the new balance: a purchase lowers it (the spent total rises), a sale raises it (the spent total falls).
    const change = value - balance(player);
    if (change < 0) player.setAttribute(SPENT, Math.min(MAX, spent(player) - change));
    else if (change > 0) refund(player, change);
    sync(player);
  };
}

function canBuy(request) {
  if (request.shop !== SHOP) return;
  // Lamps and the tome, and any sigil the Sigils plugin does not know (it could be neither used nor sold back).
  if (!UNAVAILABLE.test(request.stock) && Sigils.lookup(objOf(request.stock))) return;
  request.cancel = true;
  request.player.sendMessage("That is not available yet.");
}

/** The item a stock row sells. */
function objOf(stock) {
  const { CacheDefinitions } = core;
  const column = CacheDefinitions.getDbColumn(CacheDefinitions.getDbTableId("omnishop_stock_data"), "omnishop_stock_obj");
  return Number(CacheDefinitions.getDbRow(CacheDefinitions.getDbRowId(stock))?.column(column)[0]);
}

/** The shop's price of a stock row (its first cost's amount). */
function priceOf(stock) {
  const { CacheDefinitions } = core;
  const row = CacheDefinitions.getDbRow(CacheDefinitions.getDbRowId(stock));
  const cost = row?.column(CacheDefinitions.getDbColumn(CacheDefinitions.getDbTableId("omnishop_stock_data"), "omnishop_stock_cost")) ?? [];
  return cost.length > 1 ? Number(cost[1]) : 0;
}

/** Whether a sigil item can be sold back now: a duplicate of one the player has attuned or holds another of, and not the free one. */
function sellability(player, itemId) {
  const entry = Sigils.lookup(itemId);
  if (!entry || entry.attuned) return { ok: false, why: "Only an unattuned sigil can be sold back." };
  const held = [...player.getInventory().getItems()].filter((item) => item?.getId() === itemId)
    .reduce((total, item) => total + item.getAmount(), 0);
  const free = Number(player.getAttribute(FREE)?.[itemId]) || 0;
  // The free starting sigil is one of the held copies: only a copy beyond it can be sold, and it only as a duplicate.
  const attuned = Sigils.attunedSigils(player, core).includes(entry.sigil);
  // The free copy may since have been attuned: that form counts as it.
  if (held < 1 || held + (attuned ? 1 : 0) - free < 1) return { ok: false, why: "The free starting sigil can't be sold back." };
  const duplicate = attuned || held > 1;
  if (!duplicate) return { ok: false, why: "Only a duplicate sigil can be sold back." };
  return { ok: true };
}

function canSell(request) {
  if (request.shop !== SHOP) return;
  const result = sellability(request.player, request.itemId);
  if (!result.ok) {
    request.cancel = true;
    return;
  }
  request.sellable = true;
  request.refund = priceOf(request.stock);
}

/** A sigil used on the skull sells back as the side panel does. */
function useOnSkull(event) {
  const ids = [event.usedItemId, event.usedWithItemId];
  if (!ids.includes(SKULL)) return;
  const itemId = ids.find((id) => id !== SKULL);
  if (!Sigils.lookup(itemId)) return;
  event.handled = true;
  const { player } = event;
  const result = sellability(player, itemId);
  if (!result.ok) {
    player.sendMessage(result.why);
    return;
  }
  const stock = stockNameOf(itemId);
  const price = stock ? priceOf(stock) : 0;
  if (!(price > 0)) {
    player.sendMessage("The Skull Store does not buy that sigil.");
    return;
  }
  const slot = ids[0] === itemId ? event.usedItemSlot : event.usedWithItemSlot;
  if (player.getInventory().getItems()[slot]?.getId() !== itemId) return;
  player.getInventory().deleteAtSlot(slot, 1).refreshItems();
  refund(player, price);
  player.sendMessage(`You sell the sigil back to the Skull Store for ${price.toLocaleString("en-US")} Skull Points.`);
}

let stockByItem = null;
function stockNameOf(itemId) {
  if (!stockByItem) {
    stockByItem = new Map();
    const { CacheDefinitions } = core;
    const shop = CacheDefinitions.getDbRow(CacheDefinitions.getDbRowId(SHOP));
    const table = CacheDefinitions.getDbTableId("omnishop_shop_data");
    const objColumn = CacheDefinitions.getDbColumn(CacheDefinitions.getDbTableId("omnishop_stock_data"), "omnishop_stock_obj");
    for (const id of shop.column(CacheDefinitions.getDbColumn(table, "omnishop_shop_stock"))) {
      const row = CacheDefinitions.getDbRow(Number(id));
      const obj = Number(row.column(objColumn)[0]);
      if (!stockByItem.has(obj)) stockByItem.set(obj, CacheDefinitions.getDbRowName(Number(id)));
    }
  }
  return stockByItem.get(itemId) ?? null;
}

/** The free starting sigil: given once, and it sells back for nothing. */
function grantStarter(event) {
  const { player, itemId } = event;
  if (!player || !Sigils.lookup(itemId) || Sigils.lookup(itemId).attuned) return;
  const free = { ...(player.getAttribute(FREE) ?? {}) };
  free[itemId] = (free[itemId] ?? 0) + 1;
  player.setAttribute(FREE, free);
  player.getInventory().add(new core.Item(itemId, 1), true);
}

module.exports = function attachSkull(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.persistAttribute(EARNED, 0);
  api.persistAttribute(SPENT, 0);
  api.persistAttribute(FREE, {});
  api.onPlayerLogin(login);
  // Leaving Tutorial Island empties the inventory: give it again.
  api.onCustomEvent("tutorial:completed", login);
  api.onCanBankItem(refuseBanking);
  api.onItemAction("Deadman's skull", {
    Shop: ({ player }) => { open(player); return true; },
  });
  api.onItemOnItem(useOnSkull);
  api.onCustomEvent("omnishop:currency", currency);
  api.onCustomEvent("omnishop:can-buy", canBuy);
  api.onCustomEvent("omnishop:can-sell", canSell);
  api.onCustomEvent("deadman:skull-points", ({ player, amount }) => player && award(player, amount));
  api.onCustomEvent("deadman:skull-points-balance", (query) => { if (query.player) query.balance = balance(query.player); });
  api.onCustomEvent("deadman:grant-starter-sigil", grantStarter);
};
Object.assign(module.exports, { SKULL, balance, award });
