"use strict";

/**
 * Charges of the crystal bow and crystal shield sung at the singing bowl (issue 8075).
 *
 * - The shield "degrades 1 charge for every non-zero hit while it is equipped" and, out of charges, "becomes
 *   inactive, losing all stats" (Wiki: Crystal_shield). A new one "starts with 2,500 charges" (Wiki); capture 1162
 *   checks a new one at 2,500.
 * - The bow spends one charge a shot (a ranged ammo handler here, asking `combat:consume-charge` as other charged
 *   weapons do) and "reverts into an inactive version of itself" when empty (Wiki: Crystal_bow, the cost per shot
 *   "at 2,500 shots").
 * - At exactly 2,500 charges the item is its own id, 24123 / 24127, and any other count is 23983 / 23991: recording
 *   1002656 sends the worn bow as 24123 on the shot that leaves 2,500 and as 23983 on the next; 1001312 has a worn
 *   24127 checked at 2,500, and 01166 / 04119 a worn 23991 at 2,511 and 3,098. Singing gives the 2,500 one.
 * - Crystal shards used on either, charged or inactive, add 100 charges each up to 20,000 (Wiki: Crystal_shard), asked
 *   as the crystal armour asks (CrystalShards.js); an inactive one comes back charged.
 * - Check, in the inventory or worn, says the charges left as recorded for the shield (capture 1157, worn):
 *   "Your crystal shield has 861 charges remaining.".
 *
 * No recording shows either running out; the run-out line is the older bow's ("Your crystal bow has run out of
 * charges.", CombatFactory) for both. The Wiki gives the signet's 10% save to the crystal tools only, so it does
 * not apply here.
 */

const BankCharges = require("./BankCharges");
const { promptShards, chargesWith, shardRoom, SHARD_NAME, CHARGES_PER_SHARD } = require("./CrystalShards");

const BOW_CHARGES_META = "crystal-bow";
const SHIELD_CHARGES_META = "crystal-shield";
const START_CHARGES = 2500;
const MAX_CHARGES = 20000;

let core = null;
let api = null;
/** Charged id -> its row; inactive id -> the charged id it becomes. */
let chargedById = new Map();
let chargedByInactive = new Map();

function rows(I) {
  return [
    { label: "crystal bow", metaKey: BOW_CHARGES_META, active: I.CRYSTAL_BOW, full: I.CRYSTAL_BOW_3, inactive: I.CRYSTAL_BOW_INACTIVE_ },
    { label: "crystal shield", metaKey: SHIELD_CHARGES_META, active: I.CRYSTAL_SHIELD, full: I.CRYSTAL_SHIELD_3, inactive: I.CRYSTAL_SHIELD_INACTIVE_ },
  ];
}

/** A charged one's saved count, else a new one's 2,500; an inactive one holds none. */
function charges(item) {
  const row = chargedById.get(item?.getId?.());
  if (!row) return 0;
  const saved = Number(item.getMetaValue?.(row.metaKey)?.charges);
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : START_CHARGES;
}

/** Saves a charged one's count and gives it the id for it: the 2,500 form at exactly 2,500. True when the id changed. */
function setCharges(item, row, left) {
  const id = left === START_CHARGES ? row.full : row.active;
  item.setMetaValue(row.metaKey, { charges: left });
  if (item.getId() === id) return false;
  item.setId(id);
  return true;
}

/** An empty one: no count, the inactive id, a refresh and the run-out line. */
function runOut(player, item, row) {
  item.setMetaValue(row.metaKey, undefined);
  item.setId(row.inactive);
  refresh(player);
  player.sendMessage(`Your ${row.label} has run out of charges.`);
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  core.BonusManager?.update?.(player);
  player.getUpdateFlag?.()?.flag?.(core.Flag.APPEARANCE);
}

function check({ player, item }) {
  const row = chargedById.get(item?.getId?.());
  if (!row) return false;
  const left = charges(item);
  player.sendMessage(`Your ${row.label} has ${left.toLocaleString("en-US")} charge${left === 1 ? "" : "s"} remaining.`);
  return true;
}

/** One charge of the worn shield for each non-zero hit taken; the last one turns it inactive. */
function onIncomingDamage(entity, hitDamage) {
  if (!entity?.isPlayer?.() || !(hitDamage?.getDamage?.() > 0)) return;
  const player = entity.getAsPlayer();
  const shield = player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT];
  const row = chargedById.get(shield?.getId?.());
  if (!row || row.metaKey !== SHIELD_CHARGES_META) return;
  const left = charges(shield) - 1;
  if (left > 0) {
    if (setCharges(shield, row, left)) refresh(player);
    return;
  }
  runOut(player, shield, row);
}

function wornBow(player) {
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  const row = chargedById.get(weapon?.getId?.());
  return row?.metaKey === BOW_CHARGES_META ? { weapon, row } : null;
}

/** Ranged ammo handler: a charged bow fires (the inactive one is refused by core's "no charges left"). */
function checkAmmo(player) {
  return wornBow(player) ? true : null;
}

/** One charge a shot, unless a perk keeps it (`combat:consume-charge`, extra given back up to 20,000). */
function decrementAmmo(player, _pos, amount) {
  const worn = wornBow(player);
  if (!worn) return false;
  const { weapon, row } = worn;
  let left = charges(weapon);
  for (let shot = 0; shot < amount && left > 0; shot++) {
    const consume = { player, itemId: weapon.getId(), skip: false, extra: 0 };
    api.emitCustomEvent("combat:consume-charge", consume);
    if (consume.skip) left = Math.min(MAX_CHARGES, left + Math.max(0, consume.extra | 0));
    else left -= 1;
  }
  if (left > 0) {
    if (setCharges(weapon, row, left)) refresh(player);
  } else {
    runOut(player, weapon, row);
  }
  return true;
}

/** Crystal shards on a bow or shield, charged or inactive: asks how many, then adds 100 a shard. */
function addShards(event) {
  const { player, usedItem, usedWithItem } = event;
  const isTarget = (candidate) => chargedById.has(candidate?.getId?.()) || chargedByInactive.has(candidate?.getId?.());
  const target = isTarget(usedItem) ? usedItem : isTarget(usedWithItem) ? usedWithItem : null;
  const shards = target === usedItem ? usedWithItem : usedItem;
  if (!target || !shards) return;
  event.handled = true;
  const row = chargedById.get(target.getId()) ?? chargedById.get(chargedByInactive.get(target.getId()));
  if (shardRoom(charges(target)) < 1) {
    player.sendMessage(`Your ${row.label} cannot hold any more charges.`);
    return;
  }
  promptShards(player, target, charges, shards.getId(), (count) => {
    setCharges(target, row, chargesWith(charges(target), count));
    refresh(player);
  });
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  chargedById = new Map();
  chargedByInactive = new Map();
  for (const row of rows(core.ItemIdentifiers)) {
    for (const id of [row.active, row.full]) chargedById.set(id, row);
    chargedByInactive.set(row.inactive, row.active);
  }
}

const BANK_CHARGES = {
  ...BankCharges.SHARED.CRYSTAL_BOW_HALBERD_SHIELD, max: MAX_CHARGES, step: CHARGES_PER_SHARD, materials: [["CRYSTAL_SHARD", 1]],
  items: ["CRYSTAL_BOW", "CRYSTAL_SHIELD"],
  read: charges, write: (item, count) => setCharges(item, chargedById.get(item.getId()), count),
};

module.exports = {
  name: "CrystalBowAndShield",
  description: "Crystal bow and crystal shield charges: Check, one charge per bow shot and per hit the shield takes, crystal shards up to 20,000, and the inactive form when empty.",
  members: true,
  register(api) {
    attach(api);
    api.onItemAction("Crystal bow", { Check: check });
    api.onItemAction("Crystal shield", { Check: check });
    api.registerIncomingDamageModifier((entity, hitDamage) => onIncomingDamage(entity, hitDamage));
    api.registerRangedAmmoHandler({ checkAmmo, decrementAmmo });
    BankCharges.register(api, BANK_CHARGES);
    for (const name of ["Crystal bow", "Crystal bow (inactive)", "Crystal shield", "Crystal shield (inactive)"]) {
      api.onItemOnItem(SHARD_NAME, name, addShards, { noted: false });
    }
  },
  _test: { attach, check, charges, onIncomingDamage, addShards, checkAmmo, decrementAmmo, BOW_CHARGES_META, SHIELD_CHARGES_META },
};
