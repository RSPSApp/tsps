const fs = require("fs");
const path = require("path");
const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");

const CLICK_FIELDS = ["firstClick", "secondClick", "thirdClick", "fourthClick", "fifthClick"];

const ITEM_CURRENCY_ALIASES = {
  [ItemIdentifiers.AGILITY_ARENA_TICKET]: ["Agility arena ticket (discontinued)"],
  [ItemIdentifiers.ARCHAIC_EMBLEM_TIER_1_]: ["Archaic emblem"],
  [ItemIdentifiers.ECTO_TOKEN]: ["ecto-tokens"],
};

/**
 * How OSRS's shop messages name an amount of the currency, where the live wording is recorded:
 * "Red topaz: currently costs 240 trade sticks." (rsprox 227/01858, 237/01102).
 */
const ITEM_CURRENCY_UNITS = {
  [ItemIdentifiers.MERMAIDS_TEAR]: "mermaid tears",
  [ItemIdentifiers.TRADING_STICKS]: "trade sticks",
  // rsprox 233/03239 ticks 3410-3420: "Mining gloves: currently costs 40 unidentified minerals."
  [ItemIdentifiers.UNIDENTIFIED_MINERALS]: "unidentified minerals",
};

const ITEM_CURRENCIES = [
  ItemIdentifiers.ABYSSAL_PEARLS,
  ItemIdentifiers.AGILITY_ARENA_TICKET,
  ItemIdentifiers.ARCHAIC_EMBLEM_TIER_1_,
  ItemIdentifiers.ARCHERY_TICKET,
  ItemIdentifiers.BRIMHAVEN_VOUCHER,
  ItemIdentifiers.CASTLE_WARS_TICKET,
  ItemIdentifiers.ECTO_TOKEN,
  ItemIdentifiers.GOLDEN_NUGGET,
  ItemIdentifiers.HALLOWED_MARK,
  ItemIdentifiers.MARK_OF_GRACE,
  ItemIdentifiers.MERMAIDS_TEAR,
  ItemIdentifiers.MOLCH_PEARL,
  ItemIdentifiers.PIECES_OF_EIGHT,
  ItemIdentifiers.SPIRIT_FLAKES,
  ItemIdentifiers.STARDUST,
  ItemIdentifiers.TERMITES,
  ItemIdentifiers.TOKKUL,
  ItemIdentifiers.TRADING_STICKS,
  ItemIdentifiers.UNIDENTIFIED_MINERALS,
];

const POINT_CURRENCIES = [
  "Bounty Hunter Points",
  "Deadman Points",
  "event points",
  "Honour points",
  "Last Man Standing Points",
  "League Points",
  "Mahogany Homes Points",
  "NMZ",
  "PvP Arena Points",
  "Speedrun Points",
  "Tithe",
  "Volcanic Mine points",
  "Zeal Tokens",
];

function registerPointCurrency(api, name, aliases = []) {
  const attribute = `shop-currency:${name}`;
  api.persistAttribute(attribute);
  const amount = (player) => {
    const value = Number(player?.getAttribute?.(attribute));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  };
  const handler = {
    name,
    amount,
    add: (player, value) => player?.setAttribute?.(attribute, amount(player) + Math.max(0, Math.floor(value))),
    remove: (player, value) => player?.setAttribute?.(attribute, Math.max(0, amount(player) - Math.floor(value))),
  };
  for (const key of [name, ...aliases]) {
    if (typeof key === "string" && key.trim()) {
      api.registerShopCurrency(key.trim().toUpperCase(), handler);
    }
  }
  return handler;
}

function readShops(fileName) {
  return JSON.parse(fs.readFileSync(path.join(GameConstants.DEFINITIONS_DIRECTORY, fileName), "utf8"));
}

/** "npcId:slot" for each NPC option that opens this shop. */
function traderKeys(shop) {
  const keys = [];
  for (const trader of shop?.npcInteractions ?? []) {
    const slot = Number(trader?.optionSlot);
    if (!Number.isInteger(slot) || slot < 1 || slot > CLICK_FIELDS.length) continue;
    for (const npcId of trader?.npcIds ?? []) {
      if (Number.isInteger(npcId) && npcId >= 0) keys.push(`${npcId}:${slot}`);
    }
  }
  return keys;
}

/** The generated shops.json bindings, with an ambiguous option kept as null. */
function defaultShopkeepers() {
  const bindings = new Map();
  for (const shop of readShops("shops.json")) {
    for (const key of traderKeys(shop)) {
      const previous = bindings.get(key);
      bindings.set(key, previous === undefined ? shop.id : previous === shop.id ? previous : null);
    }
  }
  return bindings;
}

/** The world's explicit shop bindings, which keep their hard definition precedence. */
function customShopkeepers() {
  const bindings = new Map();
  for (const shop of readShops("custom-shops.json")) {
    for (const key of traderKeys(shop)) bindings.set(key, shop.id);
  }
  return bindings;
}

function shopkeepers() {
  const bindings = defaultShopkeepers();
  // A custom shop is the world's own choice, so it takes the option over whatever shops.json has there.
  for (const [key, shopId] of customShopkeepers()) bindings.set(key, shopId);
  return bindings;
}

/**
 * NPC options that open more than one shops.json shop, by "npcId:slot": the shop names. These are
 * versions of one wiki shop ("Daga's Scimitar Smithy (Default)" / "(Monkey Madness I)"), so
 * they take no fixed binding; Trade picks one as dialogue does.
 */
function sharedTraders() {
  const shops = new Map();
  for (const shop of readShops("shops.json")) {
    for (const key of traderKeys(shop)) shops.set(key, [...(shops.get(key) ?? []), shop]);
  }
  return new Map([...shops].filter(([, list]) => list.length > 1));
}

let pluginApi;
let shared = null;
let customBindings = new Map();
let uniqueBindings = new Map();

function openShop(event, shopId) {
  if (!pluginApi.core.ShopManager.open(event.player, shopId, true)) return false;
  event.handled = true;
  return true;
}

/**
 * The name the others only add a place to: "Armour Shop" beside "Armour Shop (Jatizso)" is Raum Urda-Stein's one shop
 * listed twice (the Wiki's second page redirects to the first), and the one his talk opens.
 */
function plainName(names) {
  return names.find((name) => names.every((other) => other === name || other.startsWith(`${name} (`)));
}

/**
 * Trade on an NPC with shop versions: "npc-dialogue:shop" picks the one the player's progress
 * unlocks (QuestRuntime for "(After Contact!)"-style names), else the Default version, as an
 * open_shop dialogue step does, else the shop the others are named after. With none, the option stays unhandled.
 */
function tradeVersion(event) {
  if (event.handled) return false;
  shared ??= sharedTraders();
  const shops = shared.get(`${event.npcId}:${event.clickType}`);
  if (!shops) return false;
  const names = shops.map((shop) => shop.name);
  const request = { player: event.player, npcId: event.npcId, target: null, shops: names, shop: null };
  pluginApi.emitCustomEvent("npc-dialogue:shop", request);
  const chosen = shops.find((shop) => shop.name === (request.shop ?? names.find((name) => name.endsWith(" (Default)")) ?? plainName(names)));
  if (!chosen) return false;
  return openShop(event, chosen.id);
}

/**
 * The generated shops.json bindings are a fallback behind named owners such as Castle Wars'
 * Lanthus, so they run in the post-name any-NPC hook list rather than as hard definitions.
 * Custom shops stay hard definitions because they deliberately override both.
 */
function openDefaultShop(event) {
  if (event.handled) return false;
  const key = `${event.npcId}:${event.clickType}`;
  if (customBindings.has(key)) return false;
  if (shared.has(key)) return tradeVersion(event);
  const shopId = uniqueBindings.get(key);
  return shopId === undefined ? false : openShop(event, shopId);
}

/** The cache's exact action label for an option, e.g. Lanthus's fourth click is "Trade". */
function actionLabel(npcId, slot) {
  const actions = pluginApi.core.NpcDefinition.forId(npcId).getActions();
  const label = actions?.[slot - 1];
  return typeof label === "string" && label.length > 0 ? label : null;
}

function attachShopkeepers(api) {
  const defaults = defaultShopkeepers();
  customBindings = customShopkeepers();
  uniqueBindings = new Map([...defaults].filter(([, shopId]) => shopId !== null));
  shared = sharedTraders();
  for (const [key, shopId] of customBindings) {
    const [npcId, slot] = key.split(":").map(Number);
    api.registerNpcInteraction(npcId, { [CLICK_FIELDS[slot - 1]]: { shopId } });
  }
  const actions = {};
  for (const key of defaults.keys()) {
    if (customBindings.has(key)) continue;
    const [npcId, slot] = key.split(":").map(Number);
    const label = actionLabel(npcId, slot);
    if (label) actions[label] = openDefaultShop;
  }
  api.onAnyNpcInteraction(actions);
}

module.exports = {
  name: "Shopkeepers",
  description: "Opens shops from NPC Trade options using the shop data, with default and custom NPC-to-shop bindings.",
  register(api) {
    pluginApi = api;
    for (const itemId of ITEM_CURRENCIES) {
      api.registerItemShopCurrency(itemId, {
        aliases: ITEM_CURRENCY_ALIASES[itemId],
        unit: ITEM_CURRENCY_UNITS[itemId],
      });
    }
    for (const name of POINT_CURRENCIES) {
      registerPointCurrency(api, name);
    }
    attachShopkeepers(api);
  },
  registerPointCurrency,
  shopkeepers,
  sharedTraders,
  tradeVersion,
  ITEM_CURRENCIES,
  ITEM_CURRENCY_ALIASES,
  POINT_CURRENCIES,
};
