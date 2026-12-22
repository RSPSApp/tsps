/**
 * Calquat kegs (Wiki: Calquat keg, and each brew's keg page): a knife on a calquat fruit hollows it into
 * an empty keg (the Wiki's recipe: no delay, the knife kept; Ours: no line, as none is recorded, and the
 * cache's farming_keg_scoop, by its name), and a full keg is drunk a pint at a time with the same effects
 * as a glass of its brew (Wiki), down to the empty keg (Ours: the last pint leaves the keg it came in).
 * The drinking is the Potions plugin's: each keg's pints are registered as a copy of its glass
 * ("potions:register-copy"), kept out of its pouring.
 *
 * A beer glass used on a full keg takes one of its pints (Wiki: Asgarnian ale (keg)), with the barrel's
 * glass line without its count (Ours: the keg shows its own). A glass of the brew does not go back
 * (Wiki), and a keg used on another keg is refused too (Ours: the Wiki describes pouring only into
 * glasses), both with the game's own "Nothing interesting happens.".
 */
const Common = require("./Common.Brewing");

const NOTHING = "Nothing interesting happens.";
let kegs = null;
let glasses = null;

function core() {
  return Common.core;
}

function cutFruit(event) {
  const { ItemIdentifiers: I, Item } = core();
  const slot = event.usedItemId === I.CALQUAT_FRUIT ? event.usedItemSlot : event.usedWithItemSlot;
  const inventory = event.player.getInventory();
  if (inventory.getItems()[slot]?.getId?.() !== I.CALQUAT_FRUIT) return false;
  inventory.setItem(slot, new Item(I.CALQUAT_KEG, 1)).refreshItems();
  Common.animate(event.player, "farming_keg_scoop");
  return true;
}

/**
 * Each brew's kegs (four pints first) drink as its glass, normal and mature, leaving an empty keg, with the
 * cache's farming_keg_drink (Ours: its name; no video shows a keg drunk).
 */
function registerKegs() {
  const { ItemIdentifiers: I } = core();
  const animation = Common.gameval("seq", "farming_keg_drink");
  for (const brew of Common.allBrews()) {
    for (const [glass, chain] of [[brew.glassId, brew.kegIds], [brew.matureGlassId, brew.matureKegIds]]) {
      Common.api.emitCustomEvent("potions:register-copy", { of: glass, chain: [...chain].reverse(), emptyItemId: I.CALQUAT_KEG, pours: false, animation });
    }
  }
}

/** A full keg's `{ brew, mature, pints }`, or null. */
function kegOf(itemId) {
  if (!kegs) {
    kegs = new Map();
    for (const brew of Common.allBrews()) {
      brew.kegIds.forEach((id, index) => kegs.set(id, { brew, mature: false, pints: index + 1 }));
      brew.matureKegIds.forEach((id, index) => kegs.set(id, { brew, mature: true, pints: index + 1 }));
    }
  }
  return kegs.get(itemId) ?? null;
}

function isGlassOfBrew(itemId) {
  glasses ??= new Set(Common.allBrews().flatMap((brew) => [brew.glassId, brew.matureGlassId]));
  return glasses.has(itemId);
}

/** A beer glass on a full keg, a glass of a brew on a keg or a keg on a keg (either way round). */
function useOnKeg(event) {
  const { ItemIdentifiers: I, Item } = core();
  const { player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot } = event;
  const isKeg = (id) => id === I.CALQUAT_KEG || kegOf(id) !== null;
  if (!isKeg(usedItemId) && !isKeg(usedWithItemId)) return;
  const [kegSlot, kegId, otherSlot, otherId] = isKeg(usedItemId)
    ? [usedItemSlot, usedItemId, usedWithItemSlot, usedWithItemId]
    : [usedWithItemSlot, usedWithItemId, usedItemSlot, usedItemId];
  if (isKeg(otherId) || isGlassOfBrew(otherId)) {
    event.handled = true;
    player.sendMessage(NOTHING);
    return;
  }
  const keg = kegOf(kegId);
  const inventory = player.getInventory();
  if (otherId !== I.BEER_GLASS || !keg || inventory.getItems()[kegSlot]?.getId?.() !== kegId
    || inventory.getItems()[otherSlot]?.getId?.() !== otherId) return;
  event.handled = true;
  const { brew, mature, pints } = keg;
  const product = mature ? brew.matureGlassId : brew.glassId;
  const left = pints - 1;
  inventory.setItem(kegSlot, new Item(left > 0 ? (mature ? brew.matureKegIds : brew.kegIds)[left - 1] : I.CALQUAT_KEG, 1));
  inventory.setItem(otherSlot, new Item(product, 1));
  inventory.refreshItems();
  Common.itemBox(player, product, `You fill the glass with ${Common.brewName(brew, mature)}.`);
}

module.exports = function attachKegs(api) {
  Common.bind(api);
  api.onItemOnItem("Knife", "Calquat fruit", cutFruit, { noted: false });
  api.onItemOnItem(useOnKeg, { noted: false });
  api.onServerStartup(registerKegs);
};
