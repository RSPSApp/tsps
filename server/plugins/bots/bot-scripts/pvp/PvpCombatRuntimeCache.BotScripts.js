"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");

const { server, data, lazy } = require("./Game.BotScripts");
const { KIT_DEFINITIONS } = require("./PvpKits.BotScripts");

// Combat styles are sdk.data's names ("melee", "ranged", "magic"), weapon interfaces its
// attack-style tab names ("SHORTBOW") and spells their spellbook names ("Ice Barrage").

// Resolve from the loadout, not autocast: Wilderness weapon switches clear autocast.
function resolveOffensiveSpell(player) {
  const S = server();
  const presetSpell = S.client.read.autocastSpell(player);
  const spells = S.client.read.spellbook(player) === "ancient"
    ? ["Ice Barrage", "Ice Blitz", "Ice Burst", "Ice Rush"]
    : presetSpell ? [presetSpell] : [];
  return spells.find((spell) => S.client.queries.canCast(player, spell)) ?? null;
}

function equipStyleGear(player, combatType) {
  const S = server();
  const slots = data().slots;
  const equipment = S.client.read.equipment(player);
  const twoHanded = data().item(equipment[slots.weapon]?.id)?.twoHanded === true;
  // ponytail: individual bonuses approximate switch sets; explicit sets are needed
  // if future loadouts carry competing armour with full-set effects.
  const score = (item) => {
    const b = item.bonuses ?? [];
    const attack = combatType === "magic" ? (b[3] ?? 0) :
      combatType === "ranged" ? (b[4] ?? 0) : Math.max(...b.slice(0, 3), 0);
    const strength = b[combatType === "magic" ? 12 : combatType === "ranged" ? 11 : 10] ?? 0;
    return attack + strength * 2 + b.slice(5, 10).reduce((sum, value) => sum + value, 0) * 0.01;
  };
  const bestBySlot = new Map();
  for (const entry of [...equipment, ...S.client.read.inventory(player)]) {
    if (!entry || entry.id <= 0) continue;
    const item = data().item(entry.id);
    const slot = item?.equipSlot ?? -1;
    if (slot < 0 || slot === slots.weapon || slot === slots.ammunition ||
        (slot === slots.shield && twoHanded)) continue;
    // Only consider gear the player could actually put on; the equip itself goes
    // through the same gate in EquipPacketListener.
    if (!S.client.queries.canWear(player, entry.id)) continue;
    const best = bestBySlot.get(slot);
    if (!best || score(item) > score(best)) bestBySlot.set(slot, item);
  }
  let changed = false;
  for (const [slot, item] of bestBySlot) {
    const id = item.id;
    if (S.client.read.equipment(player)[slot]?.id === id) continue;
    // Every equip can move inventory entries; resolve the live slot each time.
    const inventorySlot = resolveInventorySlotByItemId(player, id);
    if (inventorySlot >= 0) {
      // Worn at the bot's turn: the click is the change (the inventory does not move before then, so the next slot still resolves).
      changed = PvpEffects.equip(player, id, inventorySlot) || changed;
    }
  }
  return changed;
}

const STAFF_INTERFACES = new Set(["STAFF", "ANCIENT_STAFF"]);
const RANGED_INTERFACES = new Set([
  "SHORTBOW", "LONGBOW", "DARK_BOW", "CROSSBOW", "KARILS_CROSSBOW", "KNIFE", "OBBY_RINGS", "THROWNAXE",
  "DART", "JAVELIN", "BLOWPIPE",
]);
const BOW_INTERFACES = new Set(["SHORTBOW", "LONGBOW", "DARK_BOW"]);
const CROSSBOW_INTERFACES = new Set(["CROSSBOW", "KARILS_CROSSBOW"]);
function resolveConfiguredItemIds(keys, label) {
  if (!Array.isArray(keys)) throw new Error("[pvp bot loadouts] " + label + " must be an array");
  return keys.map((key) => {
    const id = data().items[key];
    if (!Number.isInteger(id)) throw new Error("[pvp bot loadouts] " + label + " has unknown ItemIdentifiers key " + key);
    return id;
  });
}

const combatDefinitions = KIT_DEFINITIONS.combat ?? {};
// Item ids from the game data on first use (Game.BotScripts lazy), not when the module loads.
const ARROW_IDS = lazy(() => new Set(resolveConfiguredItemIds(combatDefinitions.arrows, "combat.arrows")));
const BOLT_IDS = lazy(() => new Set(resolveConfiguredItemIds(combatDefinitions.bolts, "combat.bolts")));
const SPEC_WEAPON_IDS = lazy(() => new Set(resolveConfiguredItemIds(combatDefinitions.specWeapons, "combat.specWeapons")));
const SUPPORTED_SPEC_WEAPONS = lazy(() => Object.freeze([...SPEC_WEAPON_IDS]));
const SUPPORTED_KO_WEAPONS = lazy(() => Object.freeze([
  ...SUPPORTED_SPEC_WEAPONS,
  ...resolveConfiguredItemIds(combatDefinitions.koWeapons, "combat.koWeapons"),
]));
const COMBAT_ITEM_IDS = lazy(() => Object.freeze(Object.fromEntries(
  Object.entries(combatDefinitions.specialCases ?? {}).map(([name, key]) => [
    name,
    resolveConfiguredItemIds([key], "combat.specialCases." + name)[0],
  ])
)));
const START_COMBAT_POTION_NAMES = new Set(combatDefinitions.startCombatPotions ?? []);

function getWeaponId(player) {
  return player ? server().client.read.equipment(player)[data().slots.weapon]?.id ?? -1 : -1;
}

function getAmmoId(player) {
  return player ? server().client.read.equipment(player)[data().slots.ammunition]?.id ?? -1 : -1;
}

function resolveInventorySlotByItemId(player, itemId, snapshot = null, preferredSlot = -1) {
  if (!player || !Number.isInteger(itemId) || itemId <= 0) {
    return -1;
  }
  const inventoryItems = server().client.read.inventory(player);
  const validatedPreferredSlot = Number.isInteger(preferredSlot) ? preferredSlot : -1;
  if (validatedPreferredSlot >= 0) {
    const item = inventoryItems[validatedPreferredSlot];
    if (item?.id === itemId) {
      return validatedPreferredSlot;
    }
  }
  const snapshotSlot = snapshot?.slotByItemId?.get?.(itemId);
  if (Number.isInteger(snapshotSlot) && snapshotSlot >= 0) {
    const item = inventoryItems[snapshotSlot];
    if (item?.id === itemId) {
      return snapshotSlot;
    }
  }
  return inventoryItems.findIndex((item) => item?.id === itemId && item.amount > 0);
}

function isStaffInterface(weaponInterface) {
  return STAFF_INTERFACES.has(weaponInterface);
}

function isRangedInterface(weaponInterface) {
  return RANGED_INTERFACES.has(weaponInterface);
}

function classifyWeaponInterface(weaponInterface) {
  if (!weaponInterface) {
    return null;
  }
  if (isStaffInterface(weaponInterface)) {
    return "magic";
  }
  if (isRangedInterface(weaponInterface)) {
    return "ranged";
  }
  if (weaponInterface === "UNARMED") {
    return null;
  }
  return "melee";
}

function resolveCurrentCombatType(player, weaponInterface, currentWeaponId) {
  const S = server();
  if (
    S.client.read.casting(player) ||
    // Another player's autocast setting is not on screen; a staff in their hands is.
    ((player !== S.client.read.self() || S.client.read.autocastSpell(player) != null) && (isStaffInterface(weaponInterface) || S.client.read.staffEquipped(player)))
  ) {
    return "magic";
  }
  if (SPEC_WEAPON_IDS.has(currentWeaponId) && S.client.read.specialActive(player)) {
    const specialType = S.client.read.specialStyle(player);
    if (specialType != null) {
      return specialType;
    }
  }
  return classifyWeaponInterface(weaponInterface);
}

function cloneAmmoCandidate(ammo) {
  if (!ammo) {
    return null;
  }
  return {
    ammoId: ammo.ammoId,
    slot: ammo.slot,
  };
}

function buildCombatSnapshot(player, state, nowMs) {
  const pvp = state?.pvp;
  const inventoryItems = server().client.read.inventory(player);
  const currentWeaponInterface = server().client.read.weaponInterface(player);
  const currentWeaponId = getWeaponId(player);
  const currentAmmoId = getAmmoId(player);
  const currentCombatType = resolveCurrentCombatType(
    player,
    currentWeaponInterface,
    currentWeaponId
  );
  const generatedPrimaryWeaponId = Number(pvp?.generatedPrimaryWeaponId ?? -1);
  const generatedSpecWeaponId = Number(pvp?.generatedSpecWeaponId ?? -1);
  const slotByItemId = new Map();
  const styleCandidatesByType = new Map();
  let firstArrow = null;
  let firstBolt = null;
  let preferredSpecCandidate = null;
  let fallbackSpecCandidate = null;

  firstArrow = ARROW_IDS.has(currentAmmoId) ? { ammoId: currentAmmoId, slot: -1 } : null;
  firstBolt = BOLT_IDS.has(currentAmmoId) ? { ammoId: currentAmmoId, slot: -1 } : null;
  for (let slot = 0; slot < inventoryItems.length; slot++) {
    const id = inventoryItems[slot]?.id;
    if (!firstArrow && ARROW_IDS.has(id)) firstArrow = { ammoId: id, slot };
    if (!firstBolt && BOLT_IDS.has(id)) firstBolt = { ammoId: id, slot };
  }

  for (let slot = 0; slot < inventoryItems.length; slot++) {
    const item = inventoryItems[slot];
    const itemId = item?.id ?? -1;
    if (itemId <= 0) {
      continue;
    }

    if (!slotByItemId.has(itemId)) {
      slotByItemId.set(itemId, slot);
    }

    if (!preferredSpecCandidate && itemId === generatedSpecWeaponId) {
      preferredSpecCandidate = { weaponId: itemId, slot };
    } else if (!fallbackSpecCandidate && SUPPORTED_SPEC_WEAPONS.includes(itemId)) {
      fallbackSpecCandidate = { weaponId: itemId, slot };
    }

    const weaponInterface = data().item(itemId)?.weaponInterface ?? null;
    const combatType = classifyWeaponInterface(weaponInterface);
    if (combatType == null) {
      continue;
    }

    let ammo = null;
    if (BOW_INTERFACES.has(weaponInterface)) {
      ammo =
        currentAmmoId > 0 && ARROW_IDS.has(currentAmmoId)
          ? { ammoId: currentAmmoId, slot: -1 }
          : cloneAmmoCandidate(firstArrow);
    } else if (CROSSBOW_INTERFACES.has(weaponInterface)) {
      ammo =
        currentAmmoId > 0 && BOLT_IDS.has(currentAmmoId)
          ? { ammoId: currentAmmoId, slot: -1 }
          : cloneAmmoCandidate(firstBolt);
    }

    const candidate = {
      combatType,
      weaponId: itemId,
      slot,
      weaponInterface,
      ammo,
      current: false,
    };
    const existing = styleCandidatesByType.get(combatType);
    if (!existing || itemId === generatedPrimaryWeaponId ||
        (SPEC_WEAPON_IDS.has(existing.weaponId) && !SPEC_WEAPON_IDS.has(itemId))) {
      styleCandidatesByType.set(combatType, candidate);
    }
  }

  const currentWeaponType = classifyWeaponInterface(currentWeaponInterface);
  if (currentWeaponId > 0 && currentWeaponType != null) {
    let currentAmmo = null;
    if (BOW_INTERFACES.has(currentWeaponInterface)) {
      currentAmmo =
        currentAmmoId > 0 && ARROW_IDS.has(currentAmmoId)
          ? { ammoId: currentAmmoId, slot: -1 }
          : cloneAmmoCandidate(firstArrow);
    } else if (CROSSBOW_INTERFACES.has(currentWeaponInterface)) {
      currentAmmo =
        currentAmmoId > 0 && BOLT_IDS.has(currentAmmoId)
          ? { ammoId: currentAmmoId, slot: -1 }
          : cloneAmmoCandidate(firstBolt);
    }
    const alternative = styleCandidatesByType.get(currentWeaponType);
    if (!alternative || !SPEC_WEAPON_IDS.has(currentWeaponId) || currentWeaponId === generatedPrimaryWeaponId) {
      styleCandidatesByType.set(currentWeaponType, {
        combatType: currentWeaponType,
        weaponId: currentWeaponId,
        slot: -1,
        weaponInterface: currentWeaponInterface,
        ammo: currentAmmo,
        current: currentWeaponType === currentCombatType,
      });
    }
  }

  // Ancients can be manually cast without a staff (notably the NH pure preset).
  if (!styleCandidatesByType.has("magic") && server().client.read.spellbook(player) === "ancient") {
    styleCandidatesByType.set("magic", {
      combatType: "magic", weaponId: currentWeaponId, slot: -1,
      weaponInterface: currentWeaponInterface, ammo: null, current: false,
    });
  }

  return {
    nowMs,
    currentWeaponId,
    currentAmmoId,
    currentWeaponInterface,
    currentCombatType,
    slotByItemId,
    styleCandidatesByType,
    preferredSpecCandidate,
    fallbackSpecCandidate,
  };
}

function getPvpCombatSnapshot(player, state, nowMs) {
  const pvp = state?.pvp;
  if (!player || !pvp) {
    return null;
  }
  const cached = pvp.runtimeCombatSnapshot ?? null;
  const currentWeaponId = getWeaponId(player);
  const currentAmmoId = getAmmoId(player);
  const S = server();
  const currentWeaponInterface = S.client.read.weaponInterface(player);
  const castSpellId = S.client.read.casting(player);
  const autocastSpellId = S.client.read.autocastSpell(player);
  const specialActive = S.client.read.specialActive(player);
  if (
    cached &&
    cached.currentWeaponId === currentWeaponId &&
    cached.currentAmmoId === currentAmmoId &&
    cached.currentWeaponInterface === currentWeaponInterface &&
    cached.castSpellId === castSpellId &&
    cached.autocastSpellId === autocastSpellId &&
    cached.specialActive === specialActive &&
    cached.generatedPrimaryWeaponId === Number(pvp?.generatedPrimaryWeaponId ?? -1) &&
    cached.generatedPrimaryAmmoId === Number(pvp?.generatedPrimaryAmmoId ?? -1) &&
    cached.generatedSpecWeaponId === Number(pvp?.generatedSpecWeaponId ?? -1) &&
    cached.generatedSpecAmmoId === Number(pvp?.generatedSpecAmmoId ?? -1)
  ) {
    cached.nowMs = nowMs;
    return cached.snapshot;
  }
  const snapshot = buildCombatSnapshot(player, state, nowMs);
  pvp.runtimeCombatSnapshot = {
    nowMs,
    currentWeaponId,
    currentAmmoId,
    currentWeaponInterface,
    castSpellId,
    autocastSpellId,
    specialActive,
    generatedPrimaryWeaponId: Number(pvp?.generatedPrimaryWeaponId ?? -1),
    generatedPrimaryAmmoId: Number(pvp?.generatedPrimaryAmmoId ?? -1),
    generatedSpecWeaponId: Number(pvp?.generatedSpecWeaponId ?? -1),
    generatedSpecAmmoId: Number(pvp?.generatedSpecAmmoId ?? -1),
    snapshot,
  };
  return snapshot;
}

function invalidatePvpCombatSnapshot(state) {
  if (state?.pvp) {
    state.pvp.runtimeCombatSnapshot = null;
  }
}

module.exports = {
  equipStyleGear,
  resolveOffensiveSpell,
  ARROW_IDS,
  BOLT_IDS,
  COMBAT_ITEM_IDS,
  BOW_INTERFACES,
  CROSSBOW_INTERFACES,
  SPEC_WEAPON_IDS,
  SUPPORTED_SPEC_WEAPONS,
  SUPPORTED_KO_WEAPONS,
  START_COMBAT_POTION_NAMES,
  classifyWeaponInterface,
  getAmmoId,
  getPvpCombatSnapshot,
  getWeaponId,
  invalidatePvpCombatSnapshot,
  resolveInventorySlotByItemId,
  isRangedInterface,
  isStaffInterface,
  resolveCurrentCombatType,
};
