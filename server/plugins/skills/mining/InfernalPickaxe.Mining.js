/**
 * Infernal pickaxe (OSRS Wiki): a 1/3 chance that each ore is destroyed as it is
 * mined, granting about half the Smithing experience a bar would give and using one of
 * 5,000 charges. Mining experience is unaffected. An empty pickaxe turns into its
 * uncharged form, which mines like a dragon pickaxe. Created by using a smouldering stone on a
 * dragon pickaxe at 85 Smithing; a smouldering stone or dragon pickaxe recharges it, charged or not
 * (InfernalTools.js).
 * "Check" says "Infernal pickaxe: 59.4% remaining." (rsprox captures 3139, 3162). "Toggle" (Wiki,
 * 14 October 2026 update) turns the smelting off and on for every infernal pickaxe the player has;
 * the setting is kept between sessions and doesn't touch the charges. No recording has it, so its
 * messages are ours, worded like the Echo pickaxe's (rsprox 3275).
 */
const InfernalTools = require("../InfernalTools");

const COMBUST_CHANCE = 3;
const MAX_CHARGES = 5000;
const CHARGES_META_KEY = "infernal-pickaxe";
const AUTO_SMELT_ATTRIBUTE = "infernal-pickaxe:auto-smelt";
const SMITHING_LEVEL = 85;

let api = null;
let core = null;
let ItemIds = null;
let unchargedByCharged = new Map();
let chargedIds = new Set();
/**
 * Wiki: Smithing experience per combusted ore (already the halved bar experience), built once ItemIds
 * is attached. rsprox capture 3139 (rev 232): an iron combust gives 5.5.
 */
let oreXpByItem = new Map();

function oreXp(oreId) {
  return oreXpByItem.get(Number(oreId));
}

function charges(item) {
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY)?.charges);
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : MAX_CHARGES;
}

function findChargedPickaxe(player, pickaxeId) {
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  if (weapon?.getId() === pickaxeId) {
    return weapon;
  }
  return player.getInventory().getItems().find((item) => item?.getId() === pickaxeId) ?? null;
}

function useCharge(player, item) {
  const left = charges(item) - 1;
  if (left > 0) {
    item.setMetaValue(CHARGES_META_KEY, { charges: left });
    return;
  }
  item.setId(unchargedByCharged.get(item.getId()) ?? item.getId());
  item.setMetaValue(CHARGES_META_KEY, undefined);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  player.sendMessage("Your infernal pickaxe has run out of charges.");
}

/** Returns true when the ore was incinerated instead of being added. */
function tryCombustOre(player, pickaxeId, oreId) {
  const xp = oreXp(oreId);
  if (!chargedIds.has(pickaxeId) || !(xp > 0) || !autoSmelting(player)
    || Math.floor(Math.random() * COMBUST_CHANCE) !== 0) {
    return false;
  }
  const item = findChargedPickaxe(player, pickaxeId);
  if (!item) {
    return false;
  }
  player.getSkillManager().addExperiences(core.Skill.SMITHING, xp);
  useCharge(player, item);
  // A league's Smelt tasks hear the bar the ore would have made, though none is given (the 5 November 2020 update: "any of the standard Infernal tools").
  const bar = { oreId, outputId: null, barId: null, xp: null };
  api.emitCustomEvent("smithing:bar-for-ore", bar);
  if (bar.barId) api.emitCustomEvent("items:made", { player, itemId: bar.barId, amount: 1 });
  return true;
}

function autoSmelting(player) {
  return player.getAttribute(AUTO_SMELT_ATTRIBUTE) !== false;
}

/** "Check": the charges left as a share of 5,000, to one decimal place. */
function check({ player, item }) {
  if (!item || !chargedIds.has(item.getId())) return false;
  player.sendMessage(`Infernal pickaxe: ${((charges(item) / MAX_CHARGES) * 100).toFixed(1)}% remaining.`);
  return true;
}

/** Inventory Options submenu: Toggle (Change-Style belongs to ItemStyles). */
function options(event) {
  if (String(event.subOption ?? "").toLowerCase() === "toggle") {
    toggle(event);
    return true;
  }
  return false;
}

/** "Toggle", on charged and uncharged pickaxes alike. */
function toggle({ player }) {
  const on = !autoSmelting(player);
  player.setAttribute(AUTO_SMELT_ATTRIBUTE, on);
  player.sendMessage(on
    ? "Your infernal pickaxe will smelt ores into bars automatically when mined."
    : "Your infernal pickaxe will no longer smelt ores into bars automatically when mined.");
}

/** Creation from a dragon pickaxe needs 85 Smithing. */
function handlePickaxeCreation(player, sourceItem, pickaxeItem) {
  const smithing = player.getSkillManager().getCurrentLevel(core.Skill.SMITHING);
  if (smithing < SMITHING_LEVEL) {
    player.sendMessage(`You need a Smithing level of ${SMITHING_LEVEL} to do this.`);
    return true;
  }
  player.getSkillManager().addExperiences(core.Skill.MINING, 200);
  player.getSkillManager().addExperiences(core.Skill.SMITHING, 350);
  player.getInventory().deleteNumber(sourceItem.getId(), 1);
  pickaxeItem.setId(ItemIds.INFERNAL_PICKAXE);
  pickaxeItem.setMetaValue(CHARGES_META_KEY, { charges: MAX_CHARGES });
  player.getInventory().refreshItems();
  player.sendMessage("You infuse the pickaxe with the smouldering stone; it bursts into flame.");
  return true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  ItemIds = core.ItemIds;
  unchargedByCharged = new Map([
    [ItemIds.INFERNAL_PICKAXE, ItemIds.INFERNAL_PICKAXE_UNCHARGED_],
    [ItemIds.INFERNAL_PICKAXE_OR_, ItemIds.INFERNAL_PICKAXE_UNCHARGED__2],
    [ItemIds.INFERNAL_PICKAXE_OR__3, ItemIds.INFERNAL_PICKAXE_UNCHARGED__4],
  ]);
  chargedIds = new Set(unchargedByCharged.keys());
  oreXpByItem = new Map([
    [ItemIds.BLURITE_ORE, 4],
    [ItemIds.COPPER_ORE, 3.6],
    [ItemIds.TIN_ORE, 3.6],
    [ItemIds.IRON_ORE, 5.5],
    [ItemIds.SILVER_ORE, 5.5],
    [ItemIds.COAL, 6],
    [ItemIds.GOLD_ORE, 9],
    [ItemIds.MITHRIL_ORE, 12],
    [ItemIds.ADAMANTITE_ORE, 18.75],
    [ItemIds.RUNITE_ORE, 25],
    // rsprox captures 3162 (rev 232): a combusted 1kg, 5kg and 10kg piece gave 10.2, 19.2 and 28.2
    // Smithing (solved from the recorded drops). No recording combusts a 2kg piece, so it is kept.
    [core.ItemIdentifiers.SANDSTONE_1KG_, 10.2],
    [core.ItemIdentifiers.SANDSTONE_5KG_, 19.2],
    [core.ItemIdentifiers.SANDSTONE_10KG_, 28.2],
    // Wiki Infernal pickaxe: granite 500g, 2kg and 5kg.
    [core.ItemIdentifiers.GRANITE_500G_, 7.2],
    [core.ItemIdentifiers.GRANITE_2KG_, 13.2],
    [core.ItemIdentifiers.GRANITE_5KG_, 22.2],
    // Wiki Infernal pickaxe (Smithing XP table): sunstone (53 Mining) 2, rubium splinters (68) 2.
    [core.ItemIdentifiers.SUNSTONE, 2],
    [core.ItemIdentifiers.RUBIUM_SPLINTERS, 2],
  ]);

  api.persistAttribute(AUTO_SMELT_ATTRIBUTE, true);
  api.onItemAction("Infernal pickaxe", { Check: check, Toggle: toggle });
  api.onItemAction("Infernal pickaxe (or)", { Check: check, Toggle: toggle, Options: options });
  api.onItemAction("Infernal pickaxe (uncharged)", { Toggle: toggle, Options: options });

  InfernalTools.registerRecharge(api, {
    name: "infernal pickaxe", unchargedByCharged, sourceIds: [ItemIds.SMOULDERING_STONE, ItemIds.DRAGON_PICKAXE],
    metaKey: CHARGES_META_KEY, maxCharges: MAX_CHARGES, skill: core.Skill.MINING,
  });

  // Standard smouldering stone onto a tradeable dragon pickaxe creates the infernal pickaxe.
  api.onItemOnItem((event) => {
    const stoneItem = event.usedItem?.getId?.() === ItemIds.SMOULDERING_STONE
      ? event.usedItem
      : event.usedWithItem?.getId?.() === ItemIds.SMOULDERING_STONE
        ? event.usedWithItem
        : null;
    const pickaxeItem = stoneItem === event.usedItem ? event.usedWithItem : event.usedItem;
    if (!stoneItem || pickaxeItem?.getId?.() !== ItemIds.DRAGON_PICKAXE) {
      return;
    }
    event.handled = handlePickaxeCreation(event.player, stoneItem, pickaxeItem);
  });
}

module.exports = {
  attach,
  tryCombustOre,
  MAX_CHARGES,
  AUTO_SMELT_ATTRIBUTE,
  _test: { charges, useCharge, handlePickaxeCreation, oreXp: (oreId) => oreXp(oreId) },
};
