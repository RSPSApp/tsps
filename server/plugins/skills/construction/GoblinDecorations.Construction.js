"use strict";

const { api, CacheDefinitions } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");

/**
 * Goblin decorations (xmas20_decor): restyle POH curtains and stone/marble fireplaces.
 *
 * Evidence:
 * - rsprox.net 260 (rev 229, 10 Mar 2025): curtains — "You decorate the Curtains using your
 *   goblin decorations.", "Remove decorations?" / "Yes - remove it." / "No - leave it.",
 *   "You carefully remove the decorations from the Christmas curtains.",
 *   "You can only remove this kit in building mode."
 * - rsprox.net 261 (rev 229, same day): limestone fireplace — decorate/remove lines as above with
 *   "Limestone fireplace" / "Decorated limestone fireplace", plus clay refusal
 *   "Only ordinary logs can be used to light the fireplace." (Wiki: Goblin decorations).
 * - Cache locs xmas20_poh_curtains_1..3, xmas20_poh_fireplace_2/_3 (+ lit), varbits
 *   xmas20_curtain / xmas20_fireplace. Marble fireplace is not in those captures; same messages
 *   and loc swap as limestone (user).
 *
 * The item stays in the inventory (user): it is not consumed on use and not returned on remove.
 *
 * Not covered here: pools, spirit trees, animate/tick timing (not decoded from the binaries),
 * lighting a decorated fireplace.
 */

const ITEM = Ids.obj("xmas20_decor");
const CURTAIN_VARBIT = Ids.varbit("xmas20_curtain");
const FIREPLACE_VARBIT = Ids.varbit("xmas20_fireplace");

const CURTAIN_BY_BUILDABLE = {
  TORN_CURTAINS: Ids.loc("xmas20_poh_curtains_1"),
  CURTAINS: Ids.loc("xmas20_poh_curtains_2"),
  OPULENT_CURTAINS: Ids.loc("xmas20_poh_curtains_3"),
};
const FIREPLACE_BY_BUILDABLE = {
  STONE_FIREPLACE: Ids.loc("xmas20_poh_fireplace_2"),
  MARBLE_FIREPLACE: Ids.loc("xmas20_poh_fireplace_3"),
};
const CLAY_FIREPLACE = "CLAY_FIREPLACE";

const DECORATED_CURTAIN = new Set(Object.values(CURTAIN_BY_BUILDABLE));
const DECORATED_FIREPLACE = new Set([
  ...Object.values(FIREPLACE_BY_BUILDABLE),
  Ids.loc("xmas20_poh_fireplace_2_lit"),
  Ids.loc("xmas20_poh_fireplace_3_lit"),
]);
const DECORATED = new Set([...DECORATED_CURTAIN, ...DECORATED_FIREPLACE]);

const DECORATE = (name) => `You decorate the ${name} using your goblin decorations.`;
const REMOVE = (name) => `You carefully remove the decorations from the ${name}.`;
const CLAY_REFUSAL = "Only ordinary logs can be used to light the fireplace.";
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

function hotspotGroup(house, furniture) {
  const entry = house.furnitureEntries().find(row => row.furniture === furniture);
  if (!entry) return [furniture];
  return Object.values(entry.room.furnitureByLocation ?? {})
    .filter(row => row.hotspotKey === furniture.hotspotKey);
}

function syncVarbits(house) {
  const owner = house.owner;
  if (!owner?.getPacketSender) return;
  let curtains = false;
  let fireplace = false;
  for (const { furniture } of house.furnitureEntries()) {
    const id = furniture.displayObjectId;
    if (DECORATED_CURTAIN.has(id)) curtains = true;
    if (DECORATED_FIREPLACE.has(id)) fireplace = true;
  }
  const sender = owner.getPacketSender();
  sender.sendVarbit(CURTAIN_VARBIT, curtains ? 1 : 0);
  sender.sendVarbit(FIREPLACE_VARBIT, fireplace ? 1 : 0);
}

function applyDecor(house, furniture, decoratedLoc) {
  for (const piece of hotspotGroup(house, furniture)) piece.displayObjectId = decoratedLoc;
  House.saveHouse(house);
  house.redrawFurniture();
  syncVarbits(house);
}

function clearDecor(house, furniture) {
  for (const piece of hotspotGroup(house, furniture)) delete piece.displayObjectId;
  House.saveHouse(house);
  house.redrawFurniture();
  syncVarbits(house);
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
  if (house.owner !== player) return true;
  if (furniture.displayObjectId != null && DECORATED.has(furniture.displayObjectId)) return true;

  if (furniture.buildableKey === CLAY_FIREPLACE) {
    player.sendMessage(CLAY_REFUSAL);
    return true;
  }

  const decoratedLoc = CURTAIN_BY_BUILDABLE[furniture.buildableKey]
    ?? FIREPLACE_BY_BUILDABLE[furniture.buildableKey];
  if (decoratedLoc == null) return false;

  if (!player.getInventory().contains(ITEM)) return true;
  applyDecor(house, furniture, decoratedLoc);
  player.sendMessage(DECORATE(plainName(event.objectId)));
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

  const name = decoratedName(furniture.displayObjectId);
  api.sendMultiChatboxPrompt(player, REMOVE_PROMPT, REMOVE_YES, () => {
    if (House.houseFor(player) !== house || !House.isBuildingMode(player)) return;
    if (!DECORATED.has(furniture.displayObjectId)) return;
    clearDecor(house, furniture);
    player.sendMessage(REMOVE(name));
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
  DECORATE,
  REMOVE,
  CLAY_REFUSAL,
  REMOVE_BUILDING_MODE,
  REMOVE_PROMPT,
});
