/**
 * Infernal harpoon (OSRS Wiki): each fish it catches has a 1/3 chance to be cooked and destroyed,
 * giving half that fish's Cooking experience and using one of 5,000 charges; Fishing experience is
 * unaffected. With no charges left it turns into its uncharged form, which fishes like a dragon
 * harpoon. A smouldering stone on a dragon harpoon makes one (75 Fishing and 85 Cooking, not
 * boostable; 200 Fishing and 350 Cooking experience), and a smouldering stone or another dragon
 * harpoon recharges one, charged or not (InfernalTools.js). Harpoons with no charge data yet count as
 * fully charged.
 * "Toggle" (Wiki, 14 October 2026 update) turns the cooking off and on for every infernal harpoon the
 * player has; the setting is kept between sessions and doesn't touch the charges. No recording has it,
 * so its messages are ours, worded like the Echo harpoon's (rsprox 543).
 */
const InfernalTools = require("../InfernalTools");

const COOK_CHANCE = 3;
const MAX_CHARGES = 5000;
const CHARGES_META_KEY = "infernal-harpoon";
const AUTO_COOK_ATTRIBUTE = "infernal-harpoon:auto-cook";
const CREATE_LEVELS = Object.freeze({ fishing: 75, cooking: 85 });
const CREATE_XP = Object.freeze({ fishing: 200, cooking: 350 });

let api = null;
let core = null;
let unchargedByCharged = new Map();

function charges(item) {
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY)?.charges);
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : MAX_CHARGES;
}

function autoCooking(player) {
  return player.getAttribute(AUTO_COOK_ATTRIBUTE) !== false;
}

/** Inventory Options submenu: Toggle (Change-Style belongs to ItemStyles). */
function options(event) {
  if (String(event.subOption ?? "").toLowerCase() === "toggle") {
    toggle(event);
    return true;
  }
  return false;
}

/** "Toggle", on charged and uncharged harpoons alike. */
function toggle({ player }) {
  const on = !autoCooking(player);
  player.setAttribute(AUTO_COOK_ATTRIBUTE, on);
  player.sendMessage(on
    ? "Your infernal harpoon will cook fish automatically."
    : "Your infernal harpoon will no longer cook fish automatically.");
}

/**
 * The charged infernal harpoon the player is wielding or carrying, wielded first; none while
 * "Toggle" has the cooking off, so the catch is kept and no charge is used.
 */
function findCharged(player) {
  if (!autoCooking(player)) {
    return null;
  }
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  if (weapon && unchargedByCharged.has(weapon.getId())) {
    return weapon;
  }
  return player.getInventory().getItems().find((item) => item && unchargedByCharged.has(item.getId())) ?? null;
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function useCharge(player, item) {
  const left = charges(item) - 1;
  if (left > 0) {
    item.setMetaValue(CHARGES_META_KEY, { charges: left });
    return;
  }
  item.setId(unchargedByCharged.get(item.getId()));
  item.setMetaValue(CHARGES_META_KEY, undefined);
  refresh(player);
  player.sendMessage("Your infernal harpoon has run out of charges.");
}

/** Returns true when the fish was cooked and destroyed instead of going to the inventory. */
function tryCookFish(player, rawId, random = Math.random) {
  const item = findCharged(player);
  if (!item || Math.floor(random() * COOK_CHANCE) !== 0) {
    return false;
  }
  const request = { rawId, xp: null };
  api.emitCustomEvent("cooking:raw-xp", request);
  if (!(request.xp > 0)) {
    return false;
  }
  player.getSkillManager().addExperiences(core.Skill.COOKING, request.xp / 2);
  useCharge(player, item);
  // A league's Cook tasks hear the cooked fish, though none is given (the 5 November 2020 update: "any of the standard Infernal tools").
  const cooked = { rawId, cookedId: null, xp: null };
  api.emitCustomEvent("cooking:cooked", cooked);
  if (cooked.cookedId) api.emitCustomEvent("items:made", { player, itemId: cooked.cookedId, amount: 1 });
  return true;
}

/**
 * For a catch that is cooked but kept, as Tempoross's harpoonfish are (Wiki: Infernal harpoon): the
 * 1/3 roll and the charge, with the caller giving the cooked fish and its experience.
 */
function tryCookKept(player, random = Math.random) {
  const item = findCharged(player);
  if (!item || Math.floor(random() * COOK_CHANCE) !== 0) {
    return false;
  }
  useCharge(player, item);
  return true;
}

/**
 * "Check": the Wiki says the charges show "as a percentage in the chat window". The infernal axe
 * and pickaxe are recorded as "Infernal axe: 69.2% remaining." (rsprox 237/03996.txt:8285).
 */
function checkCharges({ player, item }) {
  player.sendMessage(`Infernal harpoon: ${((charges(item) / MAX_CHARGES) * 100).toFixed(1)}% remaining.`);
}

/** The inventory slot of whichever of the two used items has one of these ids. */
function slotOf(event, ids) {
  if (ids.has(event.usedItemId)) return event.usedItemSlot;
  if (ids.has(event.usedWithItemId)) return event.usedWithItemSlot;
  return -1;
}

function otherId(event, slot) {
  return slot === event.usedItemSlot ? event.usedWithItemId : event.usedItemId;
}

function makeHarpoon(event) {
  const { player } = event;
  const { Skill, ItemIdentifiers: I } = core;
  const skills = player.getSkillManager();
  if (skills.getMaxLevel(Skill.FISHING) < CREATE_LEVELS.fishing || skills.getMaxLevel(Skill.COOKING) < CREATE_LEVELS.cooking) {
    player.sendMessage(
      `You need a Fishing level of ${CREATE_LEVELS.fishing} and a Cooking level of ${CREATE_LEVELS.cooking} to do that.`
    );
    return;
  }
  const slot = slotOf(event, new Set([I.DRAGON_HARPOON]));
  const harpoon = player.getInventory().getItems()[slot];
  if (!harpoon) return;
  player.getInventory().deleteNumber(otherId(event, slot), 1);
  harpoon.setId(I.INFERNAL_HARPOON);
  harpoon.setMetaValue(CHARGES_META_KEY, undefined);
  refresh(player);
  skills.addExperiences(Skill.FISHING, CREATE_XP.fishing);
  skills.addExperiences(Skill.COOKING, CREATE_XP.cooking);
  player.sendMessage("You infuse the dragon harpoon with the smouldering stone.");
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  const I = core.ItemIdentifiers;
  unchargedByCharged = new Map([
    [I.INFERNAL_HARPOON, I.INFERNAL_HARPOON_UNCHARGED_],
    [I.INFERNAL_HARPOON_OR_, I.INFERNAL_HARPOON_UNCHARGED__2],
    [I.INFERNAL_HARPOON_OR__3, I.INFERNAL_HARPOON_UNCHARGED__4],
  ]);

  api.persistAttribute(AUTO_COOK_ATTRIBUTE, true);
  api.onItemAction("Infernal harpoon", { Check: checkCharges, Toggle: toggle });
  api.onItemAction("Infernal harpoon (or)", { Check: checkCharges, Toggle: toggle, Options: options });
  api.onItemAction("Infernal harpoon (uncharged)", { Toggle: toggle, Options: options });
  api.onItemOnItem("Smouldering stone", "Dragon harpoon", makeHarpoon, { noted: false });
  InfernalTools.registerRecharge(api, {
    name: "infernal harpoon", unchargedByCharged, sourceIds: [I.SMOULDERING_STONE, I.DRAGON_HARPOON],
    metaKey: CHARGES_META_KEY, maxCharges: MAX_CHARGES, skill: core.Skill.FISHING,
  });
}

module.exports = { attach, tryCookFish, tryCookKept, charges, MAX_CHARGES, AUTO_COOK_ATTRIBUTE };
