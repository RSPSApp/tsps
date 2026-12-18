"use strict";

const { api, CacheDefinitions } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");

/**
 * Goblin decorations (xmas20_decor): restyle POH curtains, stone/marble fireplaces, pools and
 * spirit trees.
 *
 * Evidence:
 * - rsprox.net 260 (rev 229, 10 Mar 2025): curtains — "You decorate the Curtains using your
 *   goblin decorations.", "Remove decorations?" / "Yes - remove it." / "No - leave it.",
 *   "You carefully remove the decorations from the Christmas curtains.",
 *   "You can only remove this kit in building mode."
 * - rsprox.net 261 (rev 229, same day): limestone fireplace — decorate/remove lines as above with
 *   "Limestone fireplace" / "Decorated limestone fireplace", plus clay refusal
 *   "Only ordinary logs can be used to light the fireplace." (Wiki: Goblin decorations).
 * - Cache locs xmas20_poh_curtains_1..3, xmas20_poh_fireplace_2/_3 (+ lit), xmas20_poh_pool_*,
 *   xmas20_poh_spirit_tree / xmas20_poh_spirit_ring; varbits xmas20_curtain / xmas20_fireplace /
 *   xmas20_pool / xmas20_tree. Marble fireplace, pools and spirit trees follow the same decorate /
 *   remove behaviour (user; no public pool/tree capture).
 *
 * The item stays in the inventory (user): it is not consumed on use and not returned on remove.
 * Applying or removing on one piece updates every compatible piece of that category in the house
 * (curtains, fireplaces, pools, spirit trees) — one walk of furnitureEntries, fine for a POH.
 * Both need building mode (260: "You must be in building mode to try installing furniture." /
 * "You can only remove this kit in building mode."). Each one then reloads the house behind
 * poh_loading with that style's loading jingle, the same as a room build (260/261).
 *
 * Not covered: the decorate animation itself, lighting a decorated fireplace.
 */

const ITEM = Ids.obj("xmas20_decor");
const CURTAIN_VARBIT = Ids.varbit("xmas20_curtain");
const FIREPLACE_VARBIT = Ids.varbit("xmas20_fireplace");
const POOL_VARBIT = Ids.varbit("xmas20_pool");
const TREE_VARBIT = Ids.varbit("xmas20_tree");

const CURTAIN_BY_BUILDABLE = {
  TORN_CURTAINS: Ids.loc("xmas20_poh_curtains_1"),
  CURTAINS: Ids.loc("xmas20_poh_curtains_2"),
  OPULENT_CURTAINS: Ids.loc("xmas20_poh_curtains_3"),
};
const FIREPLACE_BY_BUILDABLE = {
  STONE_FIREPLACE: Ids.loc("xmas20_poh_fireplace_2"),
  MARBLE_FIREPLACE: Ids.loc("xmas20_poh_fireplace_3"),
};
const POOL_BY_BUILDABLE = {
  RESTORATION_POOL: Ids.loc("xmas20_poh_pool_restoration"),
  REVITALISATION_POOL: Ids.loc("xmas20_poh_pool_revitalisation"),
  REJUVENATION_POOL: Ids.loc("xmas20_poh_pool_rejuvenation"),
  FANCY_REJUVENATION_POOL: Ids.loc("xmas20_poh_pool_recovery"),
  ORNATE_REJUVENATION_POOL: Ids.loc("xmas20_poh_pool_regeneration"),
};
const TREE_BY_BUILDABLE = {
  SPIRIT_TREE: Ids.loc("xmas20_poh_spirit_tree"),
  SPIRIT_TREE_AND_FAIRY_RING: Ids.loc("xmas20_poh_spirit_ring"),
};
const CLAY_FIREPLACE = "CLAY_FIREPLACE";

const DECORATED_CURTAIN = new Set(Object.values(CURTAIN_BY_BUILDABLE));
const DECORATED_FIREPLACE = new Set([
  ...Object.values(FIREPLACE_BY_BUILDABLE),
  Ids.loc("xmas20_poh_fireplace_2_lit"),
  Ids.loc("xmas20_poh_fireplace_3_lit"),
]);
const DECORATED_POOL = new Set(Object.values(POOL_BY_BUILDABLE));
const DECORATED_TREE = new Set(Object.values(TREE_BY_BUILDABLE));
const DECORATED = new Set([...DECORATED_CURTAIN, ...DECORATED_FIREPLACE, ...DECORATED_POOL, ...DECORATED_TREE]);

const DECORATED_BY_BUILDABLE = {
  ...CURTAIN_BY_BUILDABLE,
  ...FIREPLACE_BY_BUILDABLE,
  ...POOL_BY_BUILDABLE,
  ...TREE_BY_BUILDABLE,
};

/** One house-wide look per category (matches the four xmas20_* varbits). */
const CATEGORY_KEYS = {
  curtain: new Set(Object.keys(CURTAIN_BY_BUILDABLE)),
  fireplace: new Set(Object.keys(FIREPLACE_BY_BUILDABLE)),
  pool: new Set(Object.keys(POOL_BY_BUILDABLE)),
  tree: new Set(Object.keys(TREE_BY_BUILDABLE)),
};

const DECORATE = (name) => `You decorate the ${name} using your goblin decorations.`;
const REMOVE = (name) => `You carefully remove the decorations from the ${name}.`;
const CLAY_REFUSAL = "Only ordinary logs can be used to light the fireplace.";
const INSTALL_BUILDING_MODE = "You must be in building mode to try installing furniture.";
const REMOVE_BUILDING_MODE = "You can only remove this kit in building mode.";
const REMOVE_PROMPT = "Remove decorations?";
const REMOVE_YES = "Yes - remove it.";
const REMOVE_NO = "No - leave it.";

function plainName(objectId) {
  return CacheDefinitions.getObject(objectId)?.name ?? "furniture";
}

function decoratedName(displayObjectId) {
  return CacheDefinitions.getObject(displayObjectId)?.name ?? "furniture";
}

function categoryOf(buildableKey) {
  for (const [category, keys] of Object.entries(CATEGORY_KEYS)) {
    if (keys.has(buildableKey)) return category;
  }
  return null;
}

function categoryPieces(house, category) {
  const keys = CATEGORY_KEYS[category];
  if (!keys) return [];
  return house.furnitureEntries()
    .map(row => row.furniture)
    .filter(furniture => keys.has(furniture.buildableKey));
}

function syncVarbits(house) {
  const owner = house.owner;
  if (!owner?.getPacketSender) return;
  let curtains = false;
  let fireplace = false;
  let pool = false;
  let tree = false;
  for (const { furniture } of house.furnitureEntries()) {
    const id = furniture.displayObjectId;
    if (DECORATED_CURTAIN.has(id)) curtains = true;
    if (DECORATED_FIREPLACE.has(id)) fireplace = true;
    if (DECORATED_POOL.has(id)) pool = true;
    if (DECORATED_TREE.has(id)) tree = true;
  }
  const sender = owner.getPacketSender();
  sender.sendVarbit(CURTAIN_VARBIT, curtains ? 1 : 0);
  sender.sendVarbit(FIREPLACE_VARBIT, fireplace ? 1 : 0);
  sender.sendVarbit(POOL_VARBIT, pool ? 1 : 0);
  sender.sendVarbit(TREE_VARBIT, tree ? 1 : 0);
}

function applyCategory(house, category) {
  for (const furniture of categoryPieces(house, category)) {
    const loc = DECORATED_BY_BUILDABLE[furniture.buildableKey];
    if (loc != null) furniture.displayObjectId = loc;
  }
  House.saveHouse(house);
  syncVarbits(house);
}

function clearCategory(house, category) {
  for (const furniture of categoryPieces(house, category)) delete furniture.displayObjectId;
  House.saveHouse(house);
  syncVarbits(house);
}

/** The message and varbits are already sent. The house then reloads behind the loading screen. */
function reloadHouse(player, house) {
  House.rebuildRooms(player, house);
}

function furnitureAt(event) {
  const house = House.houseFor(event.player);
  if (!house) return null;
  const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  return furniture ? { house, furniture } : null;
}

function useDecorations(event) {
  if (event.itemId !== ITEM) return false;
  const found = furnitureAt(event);
  if (!found) return false;
  const { player } = event;
  const { house, furniture } = found;
  if (house.owner !== player || !House.isBuildingMode(player)) {
    player.sendMessage(INSTALL_BUILDING_MODE);
    return true;
  }

  if (furniture.buildableKey === CLAY_FIREPLACE) {
    player.sendMessage(CLAY_REFUSAL);
    return true;
  }

  const category = categoryOf(furniture.buildableKey);
  if (category == null) return false;
  // Already house-decorated for this category: one piece showing it means the kit is applied.
  if (categoryPieces(house, category).some(piece => DECORATED.has(piece.displayObjectId))) return true;

  if (!player.getInventory().contains(ITEM)) return true;
  applyCategory(house, category);
  player.sendMessage(DECORATE(plainName(event.objectId)));
  reloadHouse(player, house);
  return true;
}

function removeDecorations(event) {
  const found = furnitureAt(event);
  if (!found) return false;
  const { player } = event;
  const { house, furniture } = found;
  if (!DECORATED.has(furniture.displayObjectId)) return false;
  if (house.owner !== player) return true;

  if (!House.isBuildingMode(player)) {
    player.sendMessage(REMOVE_BUILDING_MODE);
    return true;
  }

  const category = categoryOf(furniture.buildableKey);
  if (category == null) return false;
  const name = decoratedName(furniture.displayObjectId);
  api.sendMultiChatboxPrompt(player, REMOVE_PROMPT, REMOVE_YES, () => {
    if (House.houseFor(player) !== house || !House.isBuildingMode(player)) return;
    if (!categoryPieces(house, category).some(piece => DECORATED.has(piece.displayObjectId))) return;
    clearCategory(house, category);
    player.sendMessage(REMOVE(name));
    reloadHouse(player, house);
  }, REMOVE_NO, () => {});
  return true;
}

function onHouseEnter(player, house) {
  if (house?.owner === player) syncVarbits(house);
}

function attachGoblinDecorations(api) {
  api.onItemOnObject((event) => {
    if (useDecorations(event)) event.handled = true;
  }, { noted: false });

  const removeNames = [...new Set([...DECORATED].map(id => CacheDefinitions.getObject(id)?.name).filter(Boolean))];
  for (const name of removeNames) {
    api.onObjectInteraction(name, { "Remove-decorations": (event) => {
      if (removeDecorations(event)) event.handled = true;
    } });
  }
}

Object.assign(module.exports, {
  attachGoblinDecorations,
  useDecorations,
  removeDecorations,
  syncVarbits,
  onHouseEnter,
  ITEM,
  CURTAIN_BY_BUILDABLE,
  FIREPLACE_BY_BUILDABLE,
  POOL_BY_BUILDABLE,
  TREE_BY_BUILDABLE,
  DECORATE,
  REMOVE,
  CLAY_REFUSAL,
  INSTALL_BUILDING_MODE,
  REMOVE_BUILDING_MODE,
  REMOVE_PROMPT,
});
