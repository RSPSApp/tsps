/**
 * Crystal axe charges (OSRS Wiki): created with 10,000 charges, one consumed per
 * log chopped, recharged with crystal shards (100 each, up to 20,000). An empty
 * axe turns inactive and chops like a dragon axe. Wearing an elven signet gives
 * a 10% chance to save the charge. The crystal felling axe is the same (Wiki: Crystal felling axe: 10,000 charges,
 * "one charge being depleted for each item that is chopped using it", and empty it "will act like a dragon felling
 * axe").
 */
const BankCharges = require("../../items/BankCharges");

const START_CHARGES = 10000;
const MAX_CHARGES = 20000;
const SHARD_CHARGES = 100;
const CHARGES_META_KEY = "crystal-axe";

let api = null;
let core = null;
let unchargedByCharged = new Map();
let chargedByUncharged = new Map();
let chargedIds = new Set();

function charges(item) {
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY)?.charges);
  if (Number.isFinite(saved)) {
    return Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved)));
  }
  return chargedIds.has(item?.getId?.()) ? START_CHARGES : 0;
}

/** The charged crystal axe (of `axeId`, when given) the player is wielding or carrying, wielded first. */
function findCharged(player, axeId = null) {
  const matches = (item) => item && chargedIds.has(item.getId()) && (axeId == null || item.getId() === axeId);
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  if (matches(weapon)) {
    return weapon;
  }
  return player.getInventory().getItems().find(matches) ?? null;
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
  player.sendMessage("Your crystal axe has run out of charges.");
}

function wearingSignet(player) {
  const { ELVEN_SIGNET, ELVEN_SIGNET_2, ELVEN_SIGNET_3, CELESTIAL_SIGNET, CELESTIAL_SIGNET_UNCHARGED_ } = core.ItemIdentifiers;
  return [ELVEN_SIGNET, ELVEN_SIGNET_2, ELVEN_SIGNET_3, CELESTIAL_SIGNET, CELESTIAL_SIGNET_UNCHARGED_]
    .some((id) => player.getEquipment().contains(id));
}

/** Spends one charge of the chopping axe (`axeId`) for a chopped log; returns false when the signet saved it. */
function tryUseCharge(player, random = Math.random, axeId = null) {
  const item = findCharged(player, axeId);
  if (!item) {
    return false;
  }
  if (wearingSignet(player) && random() < 0.10) {
    return false;
  }
  useCharge(player, item);
  return true;
}

function checkCharges({ player, item }) {
  const left = charges(item);
  player.sendMessage(`Your crystal axe has ${left.toLocaleString("en-US")} charge${left === 1 ? "" : "s"} left.`);
}

function addShardCharges(event) {
  const { player } = event;
  const axe = chargedIds.has(event.usedItemId) || chargedByUncharged.has(event.usedItemId)
    ? event.usedItem
    : event.usedWithItem;
  if (!axe || !(chargedIds.has(axe.getId()) || chargedByUncharged.has(axe.getId()))) {
    return;
  }
  const shardCount = player.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_SHARD);
  if (shardCount <= 0) {
    return;
  }
  const left = charges(axe);
  if (left >= MAX_CHARGES) {
    player.sendMessage("Your crystal axe cannot hold any more charges.");
    event.handled = true;
    return;
  }
  const shards = Math.min(shardCount, Math.ceil((MAX_CHARGES - left) / SHARD_CHARGES));
  player.getInventory().deleteNumber(core.ItemIdentifiers.CRYSTAL_SHARD, shards);
  if (chargedByUncharged.has(axe.getId())) {
    axe.setId(chargedByUncharged.get(axe.getId()));
  }
  axe.setMetaValue(CHARGES_META_KEY, { charges: Math.min(MAX_CHARGES, left + shards * SHARD_CHARGES) });
  refresh(player);
  player.sendMessage(`You add ${shards} crystal shard${shards === 1 ? "" : "s"} to the axe.`);
  event.handled = true;
}

const BANK_CHARGES = {
  ...BankCharges.SHARED.CRYSTAL_TOOLS, max: MAX_CHARGES, step: SHARD_CHARGES, materials: [["CRYSTAL_SHARD", 1]],
  items: ["CRYSTAL_AXE", "CRYSTAL_FELLING_AXE"],
  read: charges, write: (item, count) => item.setMetaValue(CHARGES_META_KEY, { charges: count }),
};

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  const I = core.ItemIdentifiers;
  unchargedByCharged = new Map([
    [I.CRYSTAL_AXE, I.CRYSTAL_AXE_INACTIVE_],
    [I.CRYSTAL_AXE_3, I.CRYSTAL_AXE_INACTIVE_],
    [I.CRYSTAL_FELLING_AXE, I.CRYSTAL_FELLING_AXE_INACTIVE_],
  ]);
  chargedByUncharged = new Map([
    [I.CRYSTAL_AXE_INACTIVE_, I.CRYSTAL_AXE],
    [I.CRYSTAL_AXE_INACTIVE__2, I.CRYSTAL_AXE],
    [I.CRYSTAL_FELLING_AXE_INACTIVE_, I.CRYSTAL_FELLING_AXE],
  ]);
  chargedIds = new Set(unchargedByCharged.keys());

  api.onItemAction("Crystal axe", { Check: checkCharges });
  api.onItemOnItem("Crystal shard", "Crystal axe", addShardCharges, { noted: false });
  api.onItemOnItem("Crystal shard", "Crystal axe (inactive)", addShardCharges, { noted: false });
  api.onItemAction("Crystal felling axe", { Check: checkCharges });
  api.onItemOnItem("Crystal shard", "Crystal felling axe", addShardCharges, { noted: false });
  api.onItemOnItem("Crystal shard", "Crystal felling axe (inactive)", addShardCharges, { noted: false });
  BankCharges.register(api, BANK_CHARGES);
}

module.exports = { attach, tryUseCharge, charges, MAX_CHARGES, START_CHARGES };
