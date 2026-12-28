"use strict";
const { PlayerDeathTask } = require("../../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");

/**
 * What a PvP death does to the breakable items it doesn't protect (Wiki: Items Kept on Death,
 * (broken), (l)). A PvP death is one to a player killer in the Wilderness or on other dangerous
 * PvP ground (PlayerDeathTask.isPvpDeath); anywhere else, or to a monster, nothing breaks and the
 * item goes to the grave like any other untradeable.
 *
 * - Up to level 20 Wilderness, and outside it, the item stays with the victim in its broken form.
 * - Above level 20, a lockable item is lost unless locked; a locked one becomes mangled.
 *   Items Perdu can't lock break as below level 20.
 * - The killer gets the repair cost in coins, or 500,000 for a mangled item.
 * - A death to no player, but for one that counts as PvP (the Revenant Caves), keeps a locked item beyond the kept
 *   count, at any Wilderness level ((l): "will stay with the player, in unbroken and unmangled form"; recorded: a locked infernal max cape outside the three kept items is marked kept
 *   in 234/00780 and 237/04030, where unlocked breakables are marked for the grave). A worn one stays worn (236/911325 tick 4332: the locked
 *   infernal cape's slot is the one the death does not clear).
 *
 * Protected items never break, nor does anything in a death that keeps everything (an owner's or a developer's). Before one breaks, `broken-items:pvp-death` { player, killer, item, location, area, shouldDropItems }
 * is emitted with the item still in its original form.
 */
const Common = require("./Common.BrokenItems");

const DEEP_WILDERNESS_LEVEL = 20;
const MAX_CAPE = /\bmax cape$/i;

function dropCoins(event, amount) {
  if (amount <= 0 || !event.location) return;
  const { Item, ItemIdentifiers } = Common.getCore();
  if (!PlayerDeathTask.allowsLoot(event.player, event.killer, ItemIdentifiers.COINS)) return;
  PlayerDeathTask.dropLoot(event, new Item(ItemIdentifiers.COINS, amount));
}

/** { entry, form } for an item a PvP death breaks (or loses, or mangles), or null. */
function breakable(item) {
  // A preset or meta-untradeable copy (Presets.PvpMode tags them) was never paid for: it does not break into
  // its repair cost, or every free preset would mint coins for whoever kills its wearer.
  if (item.isPresetItem?.() === true || item.isUntradeable?.() === true) return null;
  const found = Common.lookup(item.getId());
  if (!found || found.entry.ownDeathRules || found.entry.repairCost == null) return null;
  if (found.form.kind !== "unlocked" && found.form.kind !== "locked") return null;
  return found;
}

function breakOnPvpDeath(event) {
  const { player, killer, item } = event;
  if (event.kept || event.shouldDropItems === false || !PlayerDeathTask.isPvpDeath(player, killer)) return;
  const found = breakable(item);
  if (!found) return;
  const { entry, form } = found;
  // Before the item changes: content that keeps state with it (Dizana's max cape's stored ammo) sees what it was.
  Common.getApi().emitCustomEvent("broken-items:pvp-death", { player, killer, item, location: event.location, area: event.area, shouldDropItems: event.shouldDropItems });
  const deep = entry.lockable && PlayerDeathTask.deathWildernessLevel(player, true) > DEEP_WILDERNESS_LEVEL;
  if (deep && form.kind === "locked" && form.mangledId != null) {
    item.setId(form.mangledId);
    dropCoins(event, Common.DATA.mangledRepairCost);
  } else if (deep && form.kind === "unlocked") {
    item.setId(-1);
    event.handled = true;
    dropCoins(event, Common.repairCost(entry));
  } else if (form.brokenId != null) {
    // An item with no broken form in the cache (a plain ancient sceptre) is left as it is.
    item.setId(form.brokenId);
    dropCoins(event, Common.repairCost(entry));
  }
}

/**
 * `broken-items:death-cost` { item, wildernessLevel, cost }: what a PvP death at that Wilderness level costs for an
 * unprotected item it breaks, as the coins its killer gets (the Items Kept on Death guide risk value counts Perdu's
 * repair cost, Wiki: Items Kept on Death (Interface)). `cost` stays null for an item that does not break.
 */
function answerDeathCost(query) {
  const found = query?.item ? breakable(query.item) : null;
  if (!found) return;
  const { entry, form } = found;
  const deep = entry.lockable && (Number(query.wildernessLevel) || 0) > DEEP_WILDERNESS_LEVEL;
  // As breakOnPvpDeath: mangled, lost (its repair cost to the killer), or broken.
  if (deep && form.kind === "locked" && form.mangledId != null) query.cost = Common.DATA.mangledRepairCost;
  else if ((deep && form.kind === "unlocked") || form.brokenId != null) query.cost = Common.repairCost(entry);
}

/**
 * `broken-items:broken-form` { itemId, wildernessLevel, brokenId }: the form that is left of an item a PvP death at that
 * Wilderness level breaks: mangled for a locked one above level 20, else broken. `brokenId` stays null for one that has none.
 */
function answerBrokenForm(query) {
  const found = Common.lookup(query.itemId);
  if (!found) return;
  const { entry, form } = found;
  const deep = entry.lockable && Number(query.wildernessLevel) > DEEP_WILDERNESS_LEVEL;
  query.brokenId = (deep && form.kind === "locked" ? form.mangledId : null) ?? form.brokenId ?? null;
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: as breakOnPvpDeath, an unlocked item that could be locked is lost there. */
function answerLostToPvpKiller(query) {
  const found = query?.item ? breakable(query.item) : null;
  if (found?.entry.lockable && found.form.kind === "unlocked" && Number(query.wildernessLevel) > DEEP_WILDERNESS_LEVEL) query.lost = true;
}

/**
 * `broken-items:repair-cost` { itemId, cost }: Perdu's repair cost for an intact breakable (its plain
 * or locked form), what gravestones value it at when it prices a death fee. `cost` stays null for
 * anything else, a broken or mangled item included.
 */
function answerRepairCost(query) {
  const found = query?.itemId != null ? Common.lookup(query.itemId) : null;
  if (!found || found.entry.repairCost == null) return;
  if (found.form.kind !== "unlocked" && found.form.kind !== "locked") return;
  query.cost = Common.repairCost(found.entry);
}

/**
 * `gravestones:pvp-stays` { player, killer, item, preview, stays }: a broken or mangled item stays with its owner, and so
 * does one that breaks but has no broken form (Wiki, Items Kept on Death: "the broken item will remain in the victim's
 * inventory"). So do a locked item the death did not break (a rune pouch) and "the Max cape and cosmetic versions with no (broken) state". On the screen the item is still whole.
 */
function staysWithOwner(query) {
  const { player, killer, item, preview } = query;
  // A locked item with an ornament kit stays as the plain locked one does (Items Kept on Death, "Locked items with tradeable ornament kit").
  if (isLocked(item)) {
    query.stays = true;
    return;
  }
  const found = Common.lookup(item.getId());
  if (!found) {
    if (MAX_CAPE.test(item.getDefinition().getName() ?? "")) query.stays = true;
    return;
  }
  const { entry, form } = found;
  if (form.kind !== "unlocked") query.stays = true;
  else if (preview) query.stays = Boolean(entry.ownDeathRules || breakable(item));
  else if (breakable(item) && PlayerDeathTask.isPvpDeath(player, killer)) query.stays = true;
}

/** A locked item, or one with an ornament kit on it: a Void knight top (l)(or) (Items Kept on Death, "Locked items with tradeable ornament kit"). */
function isLocked(item) {
  const query = { itemId: item.getId(), plainId: null };
  Common.getApi().emitCustomEvent("ornament-kits:plain-form", query);
  return Common.lookup(query.plainId ?? query.itemId)?.form.kind === "locked";
}

/** `player-death:stays-worn`: a worn locked item such a death keeps is still worn after it. */
function stayWorn(query) {
  if (query.killer === null && isLocked(query.item) && !PlayerDeathTask.costsAsPvp(query.player, null)) query.stays = true;
}

/** A locked item stays with its owner in a death to no player. An Ultimate Ironman keeps nothing. */
function keepLocked(event) {
  if (event.killer !== null || !isLocked(event.item) || PlayerDeathTask.costsAsPvp(event.player, null)) return;
  const query = { player: event.player, mode: null };
  Common.getApi().emitCustomEvent("ironman:mode", query);
  if (query.mode !== "ultimate") event.keep = true;
}

function attach(api) {
  api.onShouldKeepItemOnDeath(keepLocked);
  api.onCustomEvent("player-death:stays-worn", stayWorn);
  api.onPlayerDeathItemDrop(breakOnPvpDeath);
  api.onCustomEvent("broken-items:death-cost", answerDeathCost);
  api.onCustomEvent("broken-items:broken-form", answerBrokenForm);
  api.onCustomEvent("broken-items:repair-cost", answerRepairCost);
  api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
  api.onCustomEvent("gravestones:pvp-stays", staysWithOwner);
}

module.exports = attach;
module.exports.breakOnPvpDeath = breakOnPvpDeath;
module.exports.answerDeathCost = answerDeathCost;
module.exports.answerRepairCost = answerRepairCost;
