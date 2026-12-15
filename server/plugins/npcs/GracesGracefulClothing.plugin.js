"use strict";

/**
 * Grace's Graceful Clothing on the cache's omnishop (revision 243): `rooftops_shop_data` sells the six
 * graceful pieces for marks of grace and amylase packs; `rooftops_shop_data_coins` sells the same pieces
 * for coins (60,000 / 90,000 / 100,000 / 50,000 / 65,000 / 65,000) and amylase for marks. The cache
 * also has the prices, one piece per purchase and no buy-back of pieces (sellable 0; amylase sells).
 *
 * Wiki (Update:The Graveyard and TFA Tweaks, 1 December 2026; Graceful outfit): duplicate pieces can be
 * bought "using GP if you've already green-logged the full set in your Collection Log". Until then only
 * the marks shop opens.
 *
 * Grace's Trade and her "Can I see what you're selling?" open it. With coins unlocked she asks which
 * shop first: "Buy Graceful with Marks." / "Buy Graceful with Coins." under "Select an option" (the
 * live screenshot in issue #7545).
 *
 * Ours (not recorded): no message when the coin shop is still locked, and the per-piece
 * `rooftop_graceful_*_unlocked` varbits are not used; the collection log is the unlock.
 */

const GRACE = "Grace";
const SHOP_NAME = "Grace's Graceful Clothing";
const MARKS_SHOP = "rooftops_shop_data";
const COINS_SHOP = "rooftops_shop_data_coins";
const PIECES = ["graceful_hood", "graceful_top", "graceful_legs", "graceful_gloves", "graceful_boots", "graceful_cape"];
const CHOICE_TITLE = "Select an option";
const CHOICES = ["Buy Graceful with Marks.", "Buy Graceful with Coins."];
/** The info panel shows each item's examine (the hood's "A sign of your grace." in the #7545 screenshot). */
const SHOPS = new Set([MARKS_SHOP, COINS_SHOP]);

let api = null;

function core() {
  return api.core;
}

/** Every piece is in the collection log ("green-logged"). */
function coinsUnlocked(player) {
  return PIECES.every((name) => {
    const query = { player, itemId: core().CacheDefinitions.getObjId(name), count: 0 };
    api.emitCustomEvent("collection-log:obtained", query);
    return Number(query.count) > 0;
  });
}

function openShop(player, shop) {
  const request = { player, shop, handled: false };
  api.emitCustomEvent("omnishop:open", request);
  return request.handled;
}

function chooseShop(player) {
  const dialogue = new (core().OptionDialogue)(0, {
    executeOption(option) {
      player.getDialogueManager().reset();
      const shop = Number(option) === 2 ? COINS_SHOP : Number(option) === 1 ? MARKS_SHOP : null;
      if (shop) openShop(player, shop);
    },
  }, ...CHOICES).setTitle(CHOICE_TITLE);
  player.getDialogueManager().startDialogues(new (core().DialogueChainBuilder)().add(dialogue));
}

function open(player) {
  if (coinsUnlocked(player)) chooseShop(player);
  else openShop(player, MARKS_SHOP);
  return true;
}

function trade({ player }) {
  return open(player);
}

/** Her transcript's "Can I see what you're selling?" ends in open_shop for this shop. */
function openFromDialogue(request) {
  if (request.action !== "open_shop" || request.target !== SHOP_NAME) return;
  request.handled = true;
  request.end = true;
  const { player } = request;
  // The transcript closes its chatbox after this handler, so the shop (or the choice) opens a tick later.
  later(() => {
    if (player.isRegistered() && player.getInterfaceId() === -1 && !player.getDialogueManager().getCurrent()) open(player);
  });
}

function later(action) {
  const { Task, TaskManager } = core();
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

function describe(request) {
  if (!SHOPS.has(request.shop)) return;
  const itemId = stockItem(request.stock);
  const examine = itemId > 0 ? core().ItemDefinition.forId(itemId)?.getExamine?.() : "";
  if (examine) request.description = examine;
}

function stockItem(stock) {
  const definitions = core().CacheDefinitions;
  const table = definitions.getDbTableId("omnishop_stock_data");
  const rowId = definitions.getDbRowId(stock);
  const row = rowId === null ? null : definitions.getDbRow(rowId);
  return row ? row.int(definitions.getDbColumn(table, "omnishop_stock_obj"), -1) : -1;
}

/** A coin purchase made some other way than the menu (a stale interface) still needs the full log. */
function canBuy(request) {
  if (request.shop === COINS_SHOP && !coinsUnlocked(request.player)) request.cancel = true;
}

module.exports = {
  name: "GracesGracefulClothing",
  description: "Grace's Graceful Clothing on the cache's shop interface: graceful for marks of grace, and for coins once the whole outfit is in the collection log.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onNpcInteraction(GRACE, { Trade: trade });
    api.onCustomEvent("npc-dialogue:action", openFromDialogue);
    api.onCustomEvent("omnishop:describe", describe);
    api.onCustomEvent("omnishop:can-buy", canBuy);
  },
  _test: { coinsUnlocked, open, openFromDialogue, describe, canBuy, MARKS_SHOP, COINS_SHOP, CHOICES },
};
