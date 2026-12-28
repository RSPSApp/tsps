"use strict";

/**
 * Charged crystal weapons (docs/crystal-weapons.md): the Bow of Faerdhinen and the Blade of Saeldor.
 * A new one holds 10,000 charges, one is used by every shot or swing, hit or miss, and crystal shards
 * add 100 each up to 20,000 (CrystalShards.js). Each charge used that leaves a multiple of 500 sends
 * a red reminder of the charges left. An emptied weapon becomes its inactive form, which has no
 * bonuses until it is charged again. A singing bowl corrupts one for good (items/crystalsinging/).
 * Shared by the two weapon plugins in this directory and the bowl.
 *
 * `defineCrystalWeapon(api, config)`, with a config from WEAPONS (`attachCrystalWeapon` hooks the result up):
 * - `name`: the weapon in messages ("bow of Faerdhinen"); `chargesKey`: the item meta holding
 *   `{ charges, used }`; `chargedName` / `inactiveName` / `corruptedName`: the cache names the hooks bind.
 * - `pairs`: [[chargedId, inactiveId]]; `usedPerPercent`: charges used per 1% of corruption progress.
 * - `corrupted`: the cache name of the plain corrupted form (its clan colours add `_<clan>`);
 *   `corruptShards`: what corrupting costs before the weapon's own progress and charges.
 */

const { MAX_CHARGES, CHARGES_PER_SHARD, SHARD_NAME, shardRoom, chargesWith, promptShards } = require("./CrystalShards");
const { askFirst, UNCHARGE_SOUND } = require("./PoweredStaff");

const NEW_CHARGES = 10000;
const WARNING_STEP = 500;

const WEAPONS = {
  bow: (ids) => ({
    name: "bow of Faerdhinen",
    chargesKey: "bow-of-faerdhinen:charges",
    chargedName: "Bow of Faerdhinen",
    inactiveName: "Bow of Faerdhinen (inactive)",
    corruptedName: "Bow of Faerdhinen (c)",
    pairs: [[ids.BOW_OF_FAERDHINEN, ids.BOW_OF_FAERDHINEN_INACTIVE_]],
    usedPerPercent: 2000,
    corrupted: "bow_of_faerdhinen_infinite",
    corruptedId: ids.BOW_OF_FAERDHINEN_C_,
    corruptShards: 2000,
  }),
  blade: (ids) => ({
    name: "blade of Saeldor",
    chargesKey: "blade-of-saeldor:charges",
    chargedName: "Blade of Saeldor",
    inactiveName: "Blade of Saeldor (inactive)",
    corruptedName: "Blade of Saeldor (c)",
    pairs: [[ids.BLADE_OF_SAELDOR, ids.BLADE_OF_SAELDOR_INACTIVE_]],
    usedPerPercent: 1000,
    corrupted: "blade_of_saeldor_infinite",
    corruptedId: ids.BLADE_OF_SAELDOR_C_,
    corruptShards: 1000,
  }),
};

/** The colours a corrupted weapon comes in besides its own (CrystalRecolour.plugin.js, and Deadman's scroll). */
const COLOURS = ["ithell", "iorwerth", "trahaearn", "cadarn", "crwys", "meilyr", "amlodd", "deadman"];

/** Ours, on the pattern of the revenant weapons' recorded Uncharge prompt (rsprox.net 4096). */
const UNCHARGE_QUESTION = "Are you sure you want to uncharge it?";
const UNCHARGE_NOTE = "If you uncharge this weapon, its charges will be lost.";
const UNCORRUPT_NOTE = "If you uncharge this weapon, the crystal shards used to corrupt it will not be returned.";

function defineCrystalWeapon(api, config) {
  const core = api.core;
  const inactiveByCharged = new Map(config.pairs);
  const chargedByInactive = new Map(config.pairs.map(([charged, inactive]) => [inactive, charged]));

  const isCharged = (id) => inactiveByCharged.has(Number(id));
  const isWeapon = (id) => isCharged(id) || chargedByInactive.has(Number(id));
  const [chargedId, inactiveId] = config.pairs[0];
  const { corruptedId } = config;
  /** The corrupted weapon in each colour, read from the cache at the first question. */
  let corruptedIds = null;
  const isCorrupted = (id) => {
    corruptedIds ??= new Set([corruptedId, ...COLOURS.map((colour) => core.CacheDefinitions.getObjId(`${config.corrupted}_${colour}`))]);
    return corruptedIds.has(Number(id));
  };
  /** Player -> the weapon whose last charge their current shot or swing spent. */
  const spent = new WeakMap();
  const weaponOf = (player) => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT] ?? null;

  function saved(item) {
    const value = item?.getMetaValue?.(config.chargesKey);
    return value && typeof value === "object" ? value : null;
  }

  /** A weapon with no saved count is new: full if charged, empty if inactive. */
  function chargesOf(item) {
    const value = Number(saved(item)?.charges);
    if (Number.isFinite(value)) return Math.max(0, Math.min(MAX_CHARGES, Math.floor(value)));
    return isCharged(item?.getId?.()) ? NEW_CHARGES : 0;
  }

  function usedOf(item) {
    const value = Number(saved(item)?.used);
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  }

  function progressOf(item) {
    return Math.min(100, Math.floor(usedOf(item) / config.usedPerPercent));
  }

  /** Stores the count and swaps between the charged and inactive form to match. */
  function store(item, charges, used) {
    item.setMetaValue(config.chargesKey, { charges, used });
    const id = item.getId();
    if (charges > 0 && chargedByInactive.has(id)) item.setId(chargedByInactive.get(id));
    if (charges <= 0 && inactiveByCharged.has(id)) item.setId(inactiveByCharged.get(id));
  }

  /**
   * The shards that corrupt this weapon: its progress and the charges it holds count towards the total
   * (Wiki, and its calculator: 2,000 - 20 a percent - 1 a 100 charges for the bow; a new bow costs 1,900
   * and a new blade 900 in rsprox.net 1159).
   */
  function corruptionCost(item) {
    const progress = progressOf(item) * (config.usedPerPercent / CHARGES_PER_SHARD);
    return Math.max(0, config.corruptShards - progress - Math.floor(chargesOf(item) / CHARGES_PER_SHARD));
  }

  /** The weapon in its slot becomes the corrupted one, which counts no charges. */
  function corrupt(item) {
    item.setId(corruptedId);
    item.setMetaValue(config.chargesKey, undefined);
  }

  /** The inactive weapon in its slot becomes the seed it was sung from: nothing of it stays. */
  function revert(item, seedId) {
    item.setId(seedId);
    item.setMetaValue(config.chargesKey, undefined);
  }

  function refresh(player) {
    player.getInventory().refreshItems();
    player.getEquipment().refreshItems();
    core.BonusManager.update(player);
    player.getUpdateFlag().flag(core.Flag.APPEARANCE);
    core.WeaponInterfaceManager.assign(player);
  }

  /** The worn weapon pays for the shot or swing; the last charge turns it inactive. */
  function useCharge(player) {
    const item = weaponOf(player);
    if (!item || !isCharged(item.getId())) return;
    // Content may spare the charge (a league relic): the question every charged weapon asks.
    // `extra`: charges given back on top (Demonic Pacts' Regenerate above 100%), up to 20,000.
    const consume = { player, itemId: item.getId(), skip: false, extra: 0 };
    api.emitCustomEvent("combat:consume-charge", consume);
    if (consume.skip) {
      if (consume.extra > 0) store(item, Math.min(MAX_CHARGES, chargesOf(item) + consume.extra), usedOf(item));
      return;
    }
    const left = Math.max(0, chargesOf(item) - 1);
    if (left === 0) {
      // The shot or swing is rolled with the charged bonuses; the weapon turns inactive after it.
      item.setMetaValue(config.chargesKey, { charges: 0, used: usedOf(item) + 1 });
      spent.set(player, item);
      return;
    }
    store(item, left, usedOf(item) + 1);
    if (left % WARNING_STEP === 0) {
      player.sendMessage(`<col=ff0000>Your ${config.name} has ${left} charges remaining.</col>`);
    }
  }

  /** The last charge's attack is over: the emptied weapon becomes its inactive form. */
  function onAttackFinished({ attacker }) {
    const player = attacker?.isPlayer?.() ? attacker.getAsPlayer() : null;
    const item = player ? spent.get(player) : null;
    if (!item) return;
    spent.delete(player);
    if (isCharged(item.getId()) && chargesOf(item) === 0) {
      store(item, 0, usedOf(item));
      refresh(player);
    }
  }

  function check({ player, item }) {
    if (!item || !isCharged(item.getId())) return false;
    const charges = chargesOf(item).toLocaleString("en-US");
    player.sendMessage(`Your ${config.name} has ${charges} charges remaining, and ${progressOf(item)}% progress towards corruption.`);
    return true;
  }

  /** Asks how many shards to add, each 100 charges, up to the cap. */
  function addShards(event) {
    const { player, usedItem, usedWithItem, usedItemId, usedWithItemId } = event;
    const weapon = isWeapon(usedItemId) ? usedItem : isWeapon(usedWithItemId) ? usedWithItem : null;
    const shards = weapon === usedItem ? usedWithItem : usedItem;
    if (!weapon || !shards) return;
    event.handled = true;
    if (shardRoom(chargesOf(weapon)) < 1) {
      player.sendMessage(`Your ${config.name} cannot hold any more charges.`);
      return;
    }
    promptShards(player, weapon, chargesOf, shards.getId(), (count) => {
      store(weapon, chargesWith(chargesOf(weapon), count), usedOf(weapon));
      refresh(player);
    });
  }

  /**
   * Uncharge, on a charged weapon or a corrupted one of any colour: it asks first, then the weapon is
   * inactive and its shards are gone. Progress made by using charges stays, as when they run out.
   */
  function uncharge({ player, item }) {
    const id = item?.getId?.();
    if (!isCharged(id) && !isCorrupted(id)) return false;
    askFirst(api, player, item, UNCHARGE_QUESTION, isCorrupted(id) ? UNCORRUPT_NOTE : UNCHARGE_NOTE, () => {
      if (item.getId() !== id) return;
      if (isCorrupted(id)) item.setId(inactiveId);
      else store(item, 0, usedOf(item));
      refresh(player);
      player.getPacketSender().sendSound(UNCHARGE_SOUND, 100, 0);
    });
    return true;
  }

  /** Sets the count and leaves what was used as it is. */
  const setCharges = (item, charges) => store(item, charges, usedOf(item));

  return {
    api, useCharge, onAttackFinished, check, addShards, uncharge, chargesOf, setCharges, progressOf, isCharged, isWeapon, isCorrupted, weaponOf,
    corruptionCost, corrupt, revert, config, chargedId, inactiveId, corruptedId,
  };
}

/** The hooks of a weapon, once each: the bowl defines the two for its own use without them. */
function attachCrystalWeapon({ api, config, onAttackFinished, check, addShards, uncharge }) {
  api.onCustomEvent("combat:attack-finished", onAttackFinished);
  api.onItemAction(config.chargedName, { Check: check, Uncharge: uncharge });
  api.onItemAction(config.corruptedName, { Uncharge: uncharge });
  api.onItemOnItem(SHARD_NAME, config.chargedName, addShards, { noted: false });
  api.onItemOnItem(SHARD_NAME, config.inactiveName, addShards, { noted: false });
}

module.exports = { attachCrystalWeapon, defineCrystalWeapon, WEAPONS, NEW_CHARGES, MAX_CHARGES, CHARGES_PER_SHARD };
