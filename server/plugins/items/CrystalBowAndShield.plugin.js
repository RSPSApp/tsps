"use strict";

/**
 * Charges of the crystal bow and crystal shield sung at the singing bowl (issue 8075).
 *
 * - The shield "degrades 1 charge for every non-zero hit while it is equipped" and, out of charges, "becomes
 *   inactive, losing all stats" (Wiki: Crystal_shield). A new one "starts with 2,500 charges" (Wiki); capture 1162
 *   checks a new one at 2,500.
 * - The bow spends one charge a shot (CombatFactory, CrystalBow.ts) and "reverts into an inactive version of itself"
 *   when empty (Wiki: Crystal_bow).
 * - Crystal shards used on either, charged or inactive, add 100 charges each up to 20,000 (Wiki: Crystal_shard), asked
 *   as the crystal armour asks (CrystalShards.js); an inactive one comes back charged.
 * - Check, in the inventory or worn, says the charges left as recorded for the shield (capture 1157, worn):
 *   "Your crystal shield has 861 charges remaining.".
 *
 * No recording shows either running out; the run-out line is the bow's existing one ("Your crystal bow has run out
 * of charges.", CombatFactory) for both. The Wiki gives the signet's 10% save to the crystal tools only, so it does
 * not apply here.
 */

const { promptShards, chargesWith, shardRoom, SHARD_NAME } = require("./CrystalShards");
const {
  CRYSTAL_BOW_CHARGES_META, CRYSTAL_BOW_START_CHARGES, CRYSTAL_BOW_MAX_CHARGES,
} = require("../../src/main/typescript/elvarg/game/content/combat/ranged/CrystalBow");

const SHIELD_CHARGES_META = "crystal-shield";

let core = null;
/** Charged id -> { label, metaKey, inactiveId, slot }; inactive id -> the charged id it becomes. */
let chargedById = new Map();
let chargedByInactive = new Map();

function rows(I) {
  return [
    { label: "crystal bow", metaKey: CRYSTAL_BOW_CHARGES_META, charged: [I.CRYSTAL_BOW, I.CRYSTAL_BOW_3], active: I.CRYSTAL_BOW, inactive: I.CRYSTAL_BOW_INACTIVE_, slot: "WEAPON_SLOT" },
    { label: "crystal shield", metaKey: SHIELD_CHARGES_META, charged: [I.CRYSTAL_SHIELD, I.CRYSTAL_SHIELD_3], active: I.CRYSTAL_SHIELD, inactive: I.CRYSTAL_SHIELD_INACTIVE_, slot: "SHIELD_SLOT" },
  ];
}

/** A charged one's saved count, else a new one's 2,500; an inactive one holds none. */
function charges(item) {
  const row = chargedById.get(item?.getId?.());
  if (!row) return 0;
  const saved = Number(item.getMetaValue?.(row.metaKey)?.charges);
  return Number.isFinite(saved) ? Math.max(0, Math.min(CRYSTAL_BOW_MAX_CHARGES, Math.floor(saved))) : CRYSTAL_BOW_START_CHARGES;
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
    shield.setMetaValue(row.metaKey, { charges: left });
    return;
  }
  shield.setMetaValue(row.metaKey, undefined);
  shield.setId(row.inactive);
  refresh(player);
  player.sendMessage(`Your ${row.label} has run out of charges.`);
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
    const now = charges(target);
    if (chargedByInactive.has(target.getId())) target.setId(chargedByInactive.get(target.getId()));
    target.setMetaValue(row.metaKey, { charges: chargesWith(now, count) });
    refresh(player);
  });
}

function attach(api) {
  core = api.core;
  chargedById = new Map();
  chargedByInactive = new Map();
  for (const row of rows(core.ItemIdentifiers)) {
    for (const id of row.charged) chargedById.set(id, row);
    chargedByInactive.set(row.inactive, row.active);
  }
}

module.exports = {
  name: "CrystalBowAndShield",
  description: "Crystal bow and crystal shield charges: Check, the shield's one charge per hit taken, crystal shards up to 20,000, and the inactive form when empty.",
  members: true,
  register(api) {
    attach(api);
    api.onItemAction("Crystal bow", { Check: check });
    api.onItemAction("Crystal shield", { Check: check });
    api.registerIncomingDamageModifier((entity, hitDamage) => onIncomingDamage(entity, hitDamage));
    for (const name of ["Crystal bow", "Crystal bow (inactive)", "Crystal shield", "Crystal shield (inactive)"]) {
      api.onItemOnItem(SHARD_NAME, name, addShards, { noted: false });
    }
  },
  _test: { attach, check, charges, onIncomingDamage, addShards, SHIELD_CHARGES_META },
};
