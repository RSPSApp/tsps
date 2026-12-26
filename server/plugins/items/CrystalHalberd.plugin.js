/**
 * Crystal halberd charges (https://oldschool.runescape.wiki/w/Crystal_halberd).
 *
 * Created with 2,500 charges, one spent per successful hit, and reverts to its
 * inactive form at zero. Crystal shards add 100 charges each up to a 20,000
 * cap, even while the halberd is inactive. The Sweep special attack counts as
 * one hit for degradation however many targets it strikes (Wiki: Crystal
 * halberd (historical), Degrading).
 *
 * At exactly 2,500 charges, as sung, it is its own id, 24125, and at any other
 * count 23987. The bow and shield are recorded doing so (CrystalBowAndShield);
 * the cache has the same pair for all three, with Configure-Charges (param
 * 2257) on the used one alone.
 */
const BankCharges = require("./BankCharges");

const START_CHARGES = 2500;
const MAX_CHARGES = 20000;
const SHARD_CHARGES = 100;
const CHARGES_META_KEY = "crystal-halberd";
const LAST_CHARGE_CYCLE_ATTRIBUTE = "crystal-halberd:last-charge-cycle";

let core = null;
let api = null;
let inactiveByActive = new Map();
let chargedIds = new Set();

/**
 * Active -> inactive id pairs. The Gauntlet halberds (23895-23897) never
 * degrade, and the pre-2019 staged halberds (13080-13101) encoded their
 * charges in the item id and were removed in 2019, so neither has a pair here.
 */
function buildIdMaps(I) {
  return new Map([
    [I.CRYSTAL_HALBERD, I.CRYSTAL_HALBERD_INACTIVE_],
    [I.CRYSTAL_HALBERD_3, I.CRYSTAL_HALBERD_INACTIVE_],
  ]);
}

function charges(item) {
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY)?.charges);
  if (Number.isFinite(saved)) {
    return Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved)));
  }
  return chargedIds.has(item?.getId?.()) ? START_CHARGES : 0;
}

/** Saves the count and gives the halberd the id for it. True when the id changed. */
function setCharges(item, left) {
  const { CRYSTAL_HALBERD, CRYSTAL_HALBERD_3 } = core.ItemIdentifiers;
  const id = left === START_CHARGES ? CRYSTAL_HALBERD_3 : CRYSTAL_HALBERD;
  item.setMetaValue(CHARGES_META_KEY, { charges: left });
  if (item.getId() === id) return false;
  item.setId(id);
  return true;
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  core.BonusManager?.update?.(player);
  player.getUpdateFlag?.()?.flag?.(core.Flag.APPEARANCE);
}

function useCharge(player, item) {
  const current = charges(item);
  if (current <= 0) {
    return;
  }
  // Content may spare the charge (a league fragment): the same question every melee weapon with charges asks.
  const consume = { player, itemId: item.getId(), skip: false, extra: 0 };
  api?.emitCustomEvent("combat:melee-charge", consume);
  api?.emitCustomEvent("combat:consume-charge", consume);
  if (consume.skip) {
    if (consume.extra > 0 && setCharges(item, Math.min(MAX_CHARGES, current + consume.extra))) refresh(player);
    return;
  }
  const left = current - 1;
  if (left > 0) {
    if (setCharges(item, left)) refresh(player);
    return;
  }
  item.setId(inactiveByActive.get(item.getId()));
  item.setMetaValue(CHARGES_META_KEY, undefined);
  refresh(player);
  player.sendMessage("Your crystal halberd has run out of charges.");
}

function wieldedCharged(player) {
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  return weapon && chargedIds.has(weapon.getId()) ? weapon : null;
}

function onHitResolved({ attacker, target, hit }) {
  if (!attacker?.isPlayer?.() || !target || !hit?.isAccurate?.() || !(hit?.getTotalDamage?.() > 0)) {
    return;
  }
  const player = attacker.getAsPlayer();
  const halberd = wieldedCharged(player);
  if (!halberd) {
    return;
  }
  // Sweep can resolve one hit per target; the wiki counts the whole special as
  // one hit, so charge at most once per game tick.
  // ponytail: tick throttle assumes every Sweep hit resolves in one cycle; if
  // targeting ever spreads them, track the swing id instead.
  const cycle = core.World?.getProcessCycle?.();
  if (cycle !== undefined) {
    if (player.getAttribute?.(LAST_CHARGE_CYCLE_ATTRIBUTE) === cycle) {
      return;
    }
    player.setAttribute?.(LAST_CHARGE_CYCLE_ATTRIBUTE, cycle);
  }
  useCharge(player, halberd);
}

function checkCharges({ player, item }) {
  const left = charges(item);
  player.sendMessage(`Your crystal halberd has ${left.toLocaleString("en-US")} charge${left === 1 ? "" : "s"} left.`);
}

function addShardCharges(event) {
  const { player } = event;
  const halberd = [event.usedItem, event.usedWithItem].find((candidate) => {
    const id = candidate?.getId?.();
    return chargedIds.has(id) || id === core.ItemIdentifiers.CRYSTAL_HALBERD_INACTIVE_;
  });
  if (!halberd) {
    return;
  }
  // Only crystal shards charge it: any other item used on the halberd spent the shards carried.
  const other = halberd === event.usedItem ? event.usedWithItem : event.usedItem;
  if (other?.getId?.() !== core.ItemIdentifiers.CRYSTAL_SHARD) {
    return;
  }
  const shardCount = player.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_SHARD);
  if (shardCount <= 0) {
    return;
  }
  const left = charges(halberd);
  if (left >= MAX_CHARGES) {
    player.sendMessage("Your crystal halberd cannot hold any more charges.");
    event.handled = true;
    return;
  }
  const shards = Math.min(shardCount, Math.ceil((MAX_CHARGES - left) / SHARD_CHARGES));
  player.getInventory().deleteNumber(core.ItemIdentifiers.CRYSTAL_SHARD, shards);
  setCharges(halberd, Math.min(MAX_CHARGES, left + shards * SHARD_CHARGES));
  refresh(player);
  player.sendMessage(`You add ${shards} crystal shard${shards === 1 ? "" : "s"} to the halberd.`);
  event.handled = true;
}

function attach(pluginApi) {
  core = pluginApi.core;
  api = pluginApi;
  inactiveByActive = buildIdMaps(core.ItemIdentifiers);
  chargedIds = new Set(inactiveByActive.keys());

  pluginApi.onItemAction("Crystal halberd", { Check: checkCharges });
  pluginApi.onItemAction("Crystal halberd (inactive)", { Check: checkCharges });
  pluginApi.onItemOnItem(addShardCharges, { noted: false });
  pluginApi.onCombatHitResolved(onHitResolved);
  BankCharges.register(pluginApi, BANK_CHARGES);
}

const BANK_CHARGES = {
  ...BankCharges.SHARED.CRYSTAL_BOW_HALBERD_SHIELD, max: MAX_CHARGES, step: SHARD_CHARGES, materials: [["CRYSTAL_SHARD", 1]],
  items: ["CRYSTAL_HALBERD"],
  read: charges, write: setCharges,
};

module.exports = {
  name: "CrystalHalberd",
  description: "Crystal halberd: starts with 2,500 charges, loses one per hit, takes crystal shards up to 20,000 and goes inactive at zero.",
  members: true,
  attach,
  register(api) {
    attach(api);
  },
  charges,
  useCharge,
  START_CHARGES,
  MAX_CHARGES,
  SHARD_CHARGES,
  _test: { buildIdMaps, charges, useCharge, addShardCharges, checkCharges, onHitResolved },
};
