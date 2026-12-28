/**
 * Infernal axe (OSRS Wiki): a 1/3 chance that each log is burnt as it is cut, giving half the
 * Firemaking experience for that log and using one of 5,000 charges. Woodcutting experience is
 * unaffected. An axe with no charges turns into its uncharged form, which cuts like a dragon axe.
 * Axes with no charge data yet are treated as fully charged.
 * A smouldering stone on a dragon axe makes one (Wiki: 61 Woodcutting and 85 Firemaking, not boostable;
 * 350 Firemaking and 200 Woodcutting experience), and a smouldering stone or another dragon axe recharges
 * one, charged or not (InfernalTools.js). No recording has the creation, so its message is worded like
 * the infernal harpoon's.
 * Live (rsprox captures 1637, 3996): a burnt log still gets "You get some logs." (sent by the
 * woodcutting loop), with the smokepuff graphic at height 150 and the fire sound; "Check" says
 * "Infernal axe: 69.2% remaining." as a game message.
 * "Toggle" (Wiki, 14 October 2026 update) turns the burning off and on for every infernal axe the
 * player has; the setting is kept between sessions and doesn't touch the charges. No recording has it,
 * so its messages are ours, worded like the Echo axe's (rsprox 3275, 3278).
 */
const InfernalTools = require("../InfernalTools");

const BURN_CHANCE = 3;
const MAX_CHARGES = 5000;
const CHARGES_META_KEY = "infernal-axe";
const AUTO_BURN_ATTRIBUTE = "infernal-axe:auto-burn";
const BURN_GRAPHIC = 86; // smokepuff
const BURN_GRAPHIC_HEIGHT = 150;
const CREATE_LEVELS = Object.freeze({ woodcutting: 61, firemaking: 85 });
const CREATE_XP = Object.freeze({ woodcutting: 200, firemaking: 350 });

let api = null;
let core = null;
let unchargedByCharged = new Map();

function charges(item) {
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY)?.charges);
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : MAX_CHARGES;
}

function findChargedAxe(player, axeId) {
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  if (weapon?.getId() === axeId) {
    return weapon;
  }
  return player.getInventory().getItems().find((item) => item?.getId() === axeId) ?? null;
}

function useCharge(player, item) {
  const left = charges(item) - 1;
  if (left > 0) {
    item.setMetaValue(CHARGES_META_KEY, { charges: left });
    return;
  }
  item.setId(unchargedByCharged.get(item.getId()));
  item.setMetaValue(CHARGES_META_KEY, undefined);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  player.sendMessage("Your infernal axe has run out of charges.");
}

/** Returns true when the log was burnt instead of going to the inventory. */
function tryBurnLog(player, axeId, logId) {
  if (!unchargedByCharged.has(axeId) || !autoBurning(player) || Math.floor(Math.random() * BURN_CHANCE) !== 0) {
    return false;
  }
  const item = findChargedAxe(player, axeId);
  const request = { logId, xp: null };
  api.emitCustomEvent("firemaking:log-xp", request);
  if (!item || !(request.xp > 0)) {
    return false;
  }
  // Wiki (Infernal axe): half the log's Firemaking XP, "increased by the Pyromancer outfit bonus".
  const outfit = { player, multiplier: 1 };
  api.emitCustomEvent("firemaking:xp-multiplier", outfit);
  player.getSkillManager().addExperiences(core.Skill.FIREMAKING, (request.xp / 2) * outfit.multiplier);
  player.performGraphic(new core.Graphic(BURN_GRAPHIC, 0, BURN_GRAPHIC_HEIGHT));
  player.getPacketSender().sendSoundEffect(core.Sound.FIRE_SUCCESSFUL.getId(), 1, 0, 1);
  useCharge(player, item);
  // A league's Burn tasks hear it, though no log is made (the 5 November 2020 update: "any of the standard Infernal tools").
  // `source`: not burnt by hand, so Shattered Relics' Hot On The Trail (the Wiki: logs burned when Firemaking, and Slash & Burn's) skips it.
  api.emitCustomEvent("league:log-burnt", { player, itemId: logId, amount: 1, tasks: true, source: "infernal" });
  return true;
}

/** "Check": the charges left as a share of 5,000, to one decimal place. */
function check({ player, item }) {
  if (!item || !unchargedByCharged.has(item.getId())) return false;
  player.sendMessage(`Infernal axe: ${((charges(item) / MAX_CHARGES) * 100).toFixed(1)}% remaining.`);
  return true;
}

function autoBurning(player) {
  return player.getAttribute(AUTO_BURN_ATTRIBUTE) !== false;
}

/** Inventory Options submenu: Toggle (Change-Style belongs to ItemStyles). */
function options(event) {
  if (String(event.subOption ?? "").toLowerCase() === "toggle") {
    toggle(event);
    return true;
  }
  return false;
}

/** "Toggle", on charged and uncharged axes alike. */
function toggle({ player }) {
  const on = !autoBurning(player);
  player.setAttribute(AUTO_BURN_ATTRIBUTE, on);
  player.sendMessage(on
    ? "Your infernal axe will now burn logs when woodcutting."
    : "Your infernal axe will no longer burn logs when woodcutting.");
}

/** Smouldering stone on a dragon axe, at 61 Woodcutting and 85 Firemaking (unboosted). */
function makeAxe(event) {
  const { player } = event;
  const { Skill, ItemIdentifiers: I } = core;
  const skills = player.getSkillManager();
  if (skills.getMaxLevel(Skill.WOODCUTTING) < CREATE_LEVELS.woodcutting
    || skills.getMaxLevel(Skill.FIREMAKING) < CREATE_LEVELS.firemaking) {
    player.sendMessage(
      `You need a Woodcutting level of ${CREATE_LEVELS.woodcutting} and a Firemaking level of ${CREATE_LEVELS.firemaking} to do that.`
    );
    return;
  }
  const axeFirst = event.usedItemId === I.DRAGON_AXE;
  const axe = player.getInventory().getItems()[axeFirst ? event.usedItemSlot : event.usedWithItemSlot];
  if (!axe) return;
  player.getInventory().deleteNumber(axeFirst ? event.usedWithItemId : event.usedItemId, 1);
  axe.setId(I.INFERNAL_AXE);
  axe.setMetaValue(CHARGES_META_KEY, undefined);
  player.getInventory().refreshItems();
  skills.addExperiences(Skill.WOODCUTTING, CREATE_XP.woodcutting);
  skills.addExperiences(Skill.FIREMAKING, CREATE_XP.firemaking);
  player.sendMessage("You infuse the dragon axe with the smouldering stone.");
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  const ids = core.ItemIdentifiers;
  unchargedByCharged = new Map([
    [ids.INFERNAL_AXE, ids.INFERNAL_AXE_UNCHARGED_],
    [ids.INFERNAL_AXE_OR_, ids.INFERNAL_AXE_UNCHARGED__2],
    [ids.INFERNAL_AXE_OR__3, ids.INFERNAL_AXE_UNCHARGED__4],
  ]);
  api.persistAttribute(AUTO_BURN_ATTRIBUTE, true);
  api.onItemAction("Infernal axe", { Check: check, Toggle: toggle });
  api.onItemAction("Infernal axe (or)", { Check: check, Toggle: toggle, Options: options });
  api.onItemAction("Infernal axe (uncharged)", { Toggle: toggle, Options: options });
  api.onItemOnItem("Smouldering stone", "Dragon axe", makeAxe, { noted: false });
  InfernalTools.registerRecharge(api, {
    name: "infernal axe", unchargedByCharged, sourceIds: [ids.SMOULDERING_STONE, ids.DRAGON_AXE],
    metaKey: CHARGES_META_KEY, maxCharges: MAX_CHARGES, skill: core.Skill.WOODCUTTING,
  });
}

module.exports = { attach, tryBurnLog, AUTO_BURN_ATTRIBUTE };
