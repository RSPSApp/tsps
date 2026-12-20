"use strict";

const { server, data } = require("./Game.BotScripts");
const Briefing = require("../Briefing.BotScripts");
const { getPvpProfile, drawKit } = require("./PvpAssignment.BotScripts");
const { KIT_DEFINITIONS, VENGEANCE_RUNES, getKit, kitStats, kitStyle } = require("./PvpKits.BotScripts");
const { SPEC_WEAPON_IDS } = require("./PvpCombatRuntimeCache.BotScripts");

const BOT_LOADOUT_DEFINITIONS = KIT_DEFINITIONS;

/** A table built on first use (the game's data is not ready when the script loads). */
function once(build) {
  let value;
  return () => (value ??= build());
}

/** "ICE_BARRAGE" → "Ice Barrage", the name sdk.data.combatSpell knows a spell by. */
function displayName(key) {
  return key.toLowerCase().split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function pool(name) {
  const entries = BOT_LOADOUT_DEFINITIONS.pools[name];
  if (!Array.isArray(entries)) throw new Error("[pvp kits] unknown pool " + name);
  return Object.freeze(entries.map((key) => itemId(key, "pool " + name)));
}

function itemId(key, label) {
  const id = data().items[key];
  if (!Number.isInteger(id)) throw new Error("[pvp kits] " + label + " has unknown ItemIdentifiers key " + key);
  return id;
}

function itemIds(keys, label) {
  if (!Array.isArray(keys)) throw new Error("[pvp kits] " + label + " must be an array");
  return keys.map((key) => itemId(key, label));
}

const COMBAT_DEFINITIONS = BOT_LOADOUT_DEFINITIONS.combat ?? {};
const SPEC_AMMO_BY_WEAPON = once(() => new Map(Object.entries(COMBAT_DEFINITIONS.specAmmo ?? {}).map(([weapon, ammo]) => [
  itemId(weapon, "combat.specAmmo"), new Set(itemIds(ammo, "combat.specAmmo." + weapon)),
])));

/** A combat spell's name, from the loadout data's key ("ICE_BARRAGE"). */
function spellName(key) {
  const name = displayName(String(key));
  if (!data().combatSpell(name)) {
    throw new Error("[pvp kits] unknown combat spell " + key);
  }
  return name;
}

function magicPackages(definitions, spellCount) {
  if (!Array.isArray(definitions)) throw new Error("[pvp kits] magic packages must be an array");
  return Object.freeze(definitions.map((definition) => {
    if (!Array.isArray(definition.spells) || definition.spells.length !== spellCount) {
      throw new Error("[pvp kits] " + definition.style + " has invalid spell list");
    }
    const spells = definition.spells.map(spellName);
    return Object.freeze({
      weight: Number(definition.weight), style: definition.style, staffs: pool(definition.staffPool),
      strikeSpell: spells[0], boltSpell: spells[spellCount === 4 ? 1 : 0],
      blastSpell: spells[spellCount === 4 ? 2 : 1], waveSpell: spells[3],
    });
  }));
}

const ANCIENT_AUTOCAST_STAVES = once(() => pool("ancient_autocast_staves"));
const REGULAR_AUTOCAST_STAVES = once(() => pool("regular_autocast_staves"));
const REGULAR_MAGIC_PACKAGES = once(() => magicPackages(BOT_LOADOUT_DEFINITIONS.regularMagicPackages, 4));
function weightedPick(definitions, rng = Math.random) {
  if (!Array.isArray(definitions) || definitions.length === 0) {
    return null;
  }
  const totalWeight = definitions.reduce((sum, definition) => {
    const weight = Number(definition?.weight ?? 0);
    return weight > 0 ? sum + weight : sum;
  }, 0);
  if (totalWeight <= 0) {
    return definitions[0] ?? null;
  }
  let roll = rng() * totalWeight;
  for (const definition of definitions) {
    const weight = Number(definition?.weight ?? 0);
    if (weight <= 0) {
      continue;
    }
    roll -= weight;
    if (roll <= 0) {
      return definition;
    }
  }
  return definitions[definitions.length - 1] ?? null;
}

function choose(values, rng = Math.random) {
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }
  return values[Math.floor(rng() * values.length)] ?? null;
}

function item(id, amount = 1) {
  return id == null ? null : { id, amount };
}

const F2P_MAGIC_PACKAGES = once(() => magicPackages(BOT_LOADOUT_DEFINITIONS.f2pMagicPackages, 2));

function buildF2pMagicPackage(options = {}) {
  const {
    tier = "blast",
    elements = ["air", "water", "earth", "fire"],
  } = options;
  const allowedStyles = new Set(Array.isArray(elements) ? elements : ["air", "water", "earth", "fire"]);
  const packages = F2P_MAGIC_PACKAGES().filter((entry) => allowedStyles.has(entry.style));
  const selected = weightedPick(packages.length > 0 ? packages : F2P_MAGIC_PACKAGES()) ?? F2P_MAGIC_PACKAGES()[3];
  return {
    spellbook: "normal",
    autocastSpell: tier === "bolt" ? selected.boltSpell : selected.blastSpell,
    staffId: choose(selected.staffs),
    style: selected.style,
  };
}

function buildMagicPackage(profile, options = {}) {
  const confidenceTier = Number(profile?.confidenceTier ?? 2);
  const allowAncients = options.allowAncients !== false;
  const preferAncients = options.preferAncients === true;
  const hotspotId = typeof options.hotspotId === "string" ? options.hotspotId : "";

  const hotspotBias =
    hotspotId === "mage_bank" || hotspotId === "chaos_temple"
      ? 2
      : hotspotId === "revs_entrance" || hotspotId === "green_drags_gate"
      ? 1
      : hotspotId === "edge_ditch" || hotspotId === "edge_south"
      ? -1
      : 0;
  const effectiveTier = Math.max(1, confidenceTier + hotspotBias);

  const deepWildHotspot = hotspotId === "mage_bank" || hotspotId === "chaos_temple";
  const shouldUseAncients =
    allowAncients &&
    (
      preferAncients ||
      effectiveTier >= 4 ||
      (deepWildHotspot && effectiveTier >= 3)
    );

  if (shouldUseAncients) {
    const autocastSpell = effectiveTier >= 4 ? "Ice Barrage" : "Ice Blitz";
    return {
      spellbook: "ancient",
      autocastSpell,
      staffId: choose(ANCIENT_AUTOCAST_STAVES()),
      style: "ancient",
    };
  }

  const regularPackage = weightedPick(REGULAR_MAGIC_PACKAGES()) ?? REGULAR_MAGIC_PACKAGES()[3];
  let autocastSpell = regularPackage.strikeSpell;
  if (effectiveTier >= 4) {
    autocastSpell = regularPackage.waveSpell;
  } else if (effectiveTier >= 3) {
    autocastSpell = regularPackage.blastSpell;
  } else if (effectiveTier >= 2) {
    autocastSpell = regularPackage.boltSpell;
  }

  return {
    spellbook: "normal",
    autocastSpell,
    staffId: choose(regularPackage.staffs) ?? choose(REGULAR_AUTOCAST_STAVES()),
    style: regularPackage.style,
  };
}

function resolveConfiguredItemId(spec, magicPackage, allowed = () => true) {
  if (spec == null) {
    return null;
  }
  const choices = Array.isArray(spec) ? spec : spec.choice;
  if (choices) {
    const candidates = choices.map((choice) => ({ choice, id: resolveConfiguredItemId(choice, magicPackage, allowed) }))
      .filter(({ choice, id }) => choice == null || id != null);
    return choose(candidates)?.id ?? null;
  }
  if (typeof spec === "string") {
    if (spec.startsWith("@")) {
      return choose(pool(spec.slice(1)).filter(allowed));
    }
    const id = spec === "magic_staff" ? magicPackage?.staffId : itemId(spec, "kit item");
    return id != null && allowed(id) ? id : null;
  }
  if (spec.pool) {
    return choose(pool(spec.pool).filter(allowed));
  }
  if (spec.magicStaff) {
    const id = magicPackage?.staffId ?? itemId(spec.magicStaff, "kit magicStaff");
    return allowed(id) ? id : null;
  }
  return spec.item ? resolveConfiguredItemId(spec.item, magicPackage, allowed) : null;
}

function resolveConfiguredItem(spec, magicPackage, allowed) {
  if (spec == null) {
    return null;
  }
  const amount = typeof spec === "object" && !Array.isArray(spec)
    ? Number(spec.amount ?? 1)
    : 1;
  const id = resolveConfiguredItemId(spec, magicPackage, allowed);
  return id == null ? null : item(id, amount);
}

const COSMETIC_SWAPS = once(() => new Map(Object.entries(BOT_LOADOUT_DEFINITIONS.cosmetics?.swaps ?? {}).map(([base, variants]) => [
  itemId(base, "cosmetics.swaps"), itemIds(variants, "cosmetics.swaps." + base),
])));

/** A rare bot wears up to cosmetics.maxSlots stat-identical cosmetic variants of its armour (gilded, trimmed, heraldic). */
function applyCosmeticSwaps(items, canWear = () => true, rng = Math.random) {
  const { chance = 0, maxSlots = 1 } = BOT_LOADOUT_DEFINITIONS.cosmetics ?? {};
  if (rng() >= chance) return items;
  const swappable = items.filter((entry) => COSMETIC_SWAPS().has(entry.id));
  const swaps = new Set();
  for (let n = 1 + Math.floor(rng() * maxSlots); n > 0 && swappable.length > swaps.size; n--) {
    let entry;
    do entry = choose(swappable, rng); while (swaps.has(entry));
    swaps.add(entry);
  }
  return items.map((entry) => {
    if (!swaps.has(entry)) return entry;
    const id = choose(COSMETIC_SWAPS().get(entry.id).filter(canWear), rng);
    return id == null ? entry : item(id);
  });
}

const OUTFITS = once(() => new Map(BOT_LOADOUT_DEFINITIONS.outfits.flatMap(({ kits, sets }) =>
  kits.map(id => [id, sets.map(set => itemIds(set, "outfit"))]))));

function dressKit(definition, equipment, canWear, rng = Math.random) {
  const sets = OUTFITS().get(definition.id);
  if (!sets || rng() >= 0.3) return equipment;
  const D = data();
  const worn = new Map(equipment.map(entry => [D.item(entry.id).equipSlot, entry]));
  const choices = choose(sets, rng);
  if (!choices.every(canWear)) return equipment;
  // A team cape can pay for a coordinated outfit without adding value to the roll.
  const replacements = [...choices];
  if (worn.get(D.slots.cape)?.id === D.items.OBSIDIAN_CAPE || rng() < 0.25) {
    replacements.push(itemId("TEAM_" + (1 + Math.floor(rng() * 50)) + "_CAPE", "team cape"));
  }
  let balance = 0;
  for (const id of replacements) {
    const { equipSlot, value } = D.item(id);
    const old = worn.get(equipSlot);
    balance += (old ? D.item(old.id).value : 0) - value;
    worn.set(equipSlot, item(id));
  }
  return balance >= 0 ? [...worn.values()] : equipment;
}

function buildConfiguredEquipment(definition, magicPackage) {
  const canWear = (id) => data().canWearWithStats(definition.stats, id);
  const equipment = Object.values(definition.equipment ?? {})
    .map((spec) => resolveConfiguredItem(spec, magicPackage, canWear))
    .filter((entry) => entry != null);
  return applyCosmeticSwaps(dressKit(definition, equipment, canWear), canWear);
}

function buildConfiguredInventory(definition, magicPackage) {
  // Switches are worn mid-fight, so a pool only offers gear the build can wear, as equipment does.
  const wearable = (id) => (data().item(id)?.equipSlot ?? -1) < 0 || data().canWearWithStats(definition.stats, id);
  const inventory = [];
  // The staff supplies its element. Allow 32 casts, including air for non-wind spells.
  if (definition.magic?.type === "f2p") {
    const I = data().items;
    inventory.push(item(definition.magic.tier === "bolt" ? I.CHAOS_RUNE : I.DEATH_RUNE, 32));
    if (magicPackage.style !== "air") inventory.push(item(I.AIR_RUNE, 128));
  }
  // Reserve three slots before filling with food, enough for four casts of Vengeance.
  if (definition.spellbook === "LUNAR" && definition.stats[6] >= 94 && definition.stats[1] >= 40) {
    for (const [key, amount] of Object.entries(VENGEANCE_RUNES)) {
      inventory.push(item(itemId(key, "Vengeance"), amount * 4));
    }
  }
  for (const spec of definition.inventory ?? []) {
    const repeat = typeof spec === "object" && !Array.isArray(spec)
      ? Number(spec?.repeat ?? 1)
      : 1;
    for (let i = 0; i < repeat; i++) {
      const resolved = resolveConfiguredItem(spec, magicPackage, wearable);
      if (resolved) inventory.push(resolved);
    }
  }
  const fillId = resolveConfiguredItemId(definition.fill, magicPackage);
  while (fillId != null && inventory.length < 28) {
    inventory.push(item(fillId));
  }
  return inventory.slice(0, 28);
}

function resolveConfiguredMagicPackage(definition, profile, state) {
  const magic = definition.magic;
  if (!magic) {
    return null;
  }
  if (magic.type === "f2p") {
    return buildF2pMagicPackage(magic);
  }
  return buildMagicPackage(profile, {
    allowAncients: magic.allowAncients === true,
    preferAncients: magic.preferAncients === true,
    hotspotId: state?.pvp?.hotspotId,
  });
}

function buildConfiguredKit(definition) {
  const autocastSpell = definition.autocastSpell == null
    ? null
    : spellName(definition.autocastSpell);
  return Object.freeze({
    id: definition.id,
    spellbook: String(definition.spellbook ?? "NORMAL").toLowerCase(),
    autocastSpell,
    resolveMagicPackage: definition.magic
      ? (profile, state) => resolveConfiguredMagicPackage(definition, profile, state)
      : null,
    equipment: (magicPackage) => buildConfiguredEquipment(definition, magicPackage),
    inventory: (magicPackage) => buildConfiguredInventory(definition, magicPackage),
  });
}

const BUILT_KITS = new Map();
function builtKit(definition) {
  if (!BUILT_KITS.has(definition.id)) BUILT_KITS.set(definition.id, buildConfiguredKit(definition));
  return BUILT_KITS.get(definition.id);
}

/**
 * The kit a PvP bot gears up with, plain data for the account setup kit the host applies at login: its kit (or one drawn for
 * its hotspot or band when it has none), with the kit's magic package and cosmetics rolled.
 */
function buildGeneratedKit(player, state) {
  const profile = getPvpProfile(state?.pvp?.profileId);
  const definition = getKit(state?.pvp?.kitId) ??
    drawKit({ hotspotId: state?.pvp?.hotspotId, band: state?.pvp?.combatLevelRange, profile });
  if (!definition) {
    return null;
  }
  const built = builtKit(definition);
  const magicPackage = typeof built.resolveMagicPackage === "function" ? built.resolveMagicPackage(profile, state) : null;
  const kit = {
    name: `PvP ${definition.id}`,
    inventory: built.inventory(magicPackage),
    equipment: built.equipment(magicPackage),
    stats: kitStats(definition, profile),
    spellbook: magicPackage?.spellbook ?? built.spellbook ?? "normal",
    autocast: magicPackage?.autocastSpell ?? built.autocastSpell ?? null,
  };
  // The staff can be a switch or the starting weapon. Reserve three food slots for 16 casts.
  const I = data().items;
  if ([...kit.equipment, ...kit.inventory].some(entry => entry.id === I.ANCIENT_STAFF)) {
    kit.spellbook = "ancient";
    const barrage = kit.stats[6] >= data().combatSpell("Ice Barrage").level;
    kit.autocast = barrage ? "Ice Barrage" : "Ice Blitz";
    kit.inventory.unshift(item(I.WATER_RUNE, 16 * (barrage ? 6 : 3)), item(I.BLOOD_RUNE, 32),
      item(I.DEATH_RUNE, 16 * (barrage ? 4 : 2)));
    kit.inventory = kit.inventory.slice(0, 28);
  }
  return { kit, kitId: definition.id, style: kitStyle(definition), profileId: profile?.id ?? "standard" };
}

/**
 * A PvP kit as an account setup (accounts/setup/Setup.AccountSetup), for a script's `setup`: its levels,
 * worn gear, inventory and spellbook, rolled as a PvP bot's would be. `kitId` null draws a
 * members kit (any kit on a free world).
 */
function kitAccountSetup(kitId = null, profileId = "standard") {
  const generated = buildGeneratedKit(null, { pvp: { kitId, profileId } });
  if (!generated) return {};
  const { kit } = generated;
  const names = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic"];
  const items = (list) => list.filter((entry) => entry?.id > 0).map((entry) => [entry.id, entry.amount ?? 1]);
  return {
    skills: Object.fromEntries(names.map((name, i) => [name, kit.stats[i]])),
    equipment: items(kit.equipment),
    inventory: items(kit.inventory),
    spellbook: kit.spellbook,
  };
}

/** True when a PvP bot has nothing on, or is wearing armour but no weapon. */
function needsLoadoutRestore(player) {
  const items = player ? server().client.read.equipment(player) : [];
  if (!items.some((item) => (item?.id ?? 0) > 0)) {
    return true;
  }
  return !((items[data().slots.weapon]?.id ?? 0) > 0);
}

/** True when the bot wears nothing: a regear cannot disturb any fight. */
function hasNoEquipment(player) {
  return !server().client.read.equipment(player).some((item) => (item?.id ?? -1) > 0);
}

/** Leaves the named equipment slots of a kit empty (a minigame's bots wear no cape: the game gives its own). */
function emptySlots(kit, names) {
  if (!Array.isArray(names) || !names.length || !Array.isArray(kit?.equipment)) return;
  for (const name of names) {
    const slot = data().slots[name];
    if (Number.isInteger(slot) && slot < kit.equipment.length) kit.equipment[slot] = { id: -1, amount: 0 };
  }
}

/**
 * The kit a PvP bot's assignment names, as the account setup its first login applies (levels, gear, inventory, spellbook):
 * the script's `adjustKit` and `emptySlots` on it, as the plan's `pvpKit` setup is. The host hands it to the bot before it
 * logs in; the script itself never changes its account.
 */
function stateKitSetup(state, adjustKit) {
  if (!state?.pvp) return {};
  const generated = buildGeneratedKit(null, state);
  if (!generated?.kit) return {};
  adjustKit?.({ data: data(), home: state.home }, generated.kit);
  emptySlots(generated.kit, state.pvp.emptySlots);
  state.pvp.kitId = generated.kitId;
  recordKit(state, generated);
  // Login supplies this kit. Loading a preset on the first turn would overwrite it.
  state.pvp.loadoutPending = false;
  const names = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic"];
  const items = (list) => list.filter((entry) => entry?.id > 0).map((entry) => [entry.id, entry.amount ?? 1]);
  const { kit } = generated;
  return {
    skills: Object.fromEntries(names.map((name, i) => [name, kit.stats[i]])),
    equipment: items(kit.equipment),
    inventory: items(kit.inventory),
    spellbook: kit.spellbook,
  };
}

/** What the script reads of its kit (its style, its main and special weapons and their ammunition), from the assignment. */
function recordKit(state, generated = null) {
  if (!state?.pvp?.kitId || (!generated && state.pvp.kitRecorded === state.pvp.kitId)) return;
  // Login already rolled the gear. Rolling again can select a switch the bot never received.
  generated ??= buildGeneratedKit(null, state);
  if (!generated?.kit) return;
  const slots = data().slots;
  const { equipment, inventory } = generated.kit;
  const slotOf = (entry) => data().item(entry?.id)?.equipSlot ?? -1;
  state.pvp.kitRecorded = generated.kitId;
  state.pvp.f2pAutocast = getKit(generated.kitId)?.magic?.type === "f2p" ? generated.kit.autocast : null;
  state.pvp.preferredCombatStyle = generated.style;
  state.pvp.generatedPrimaryWeaponId = equipment.find((entry) => slotOf(entry) === slots.weapon)?.id ?? null;
  state.pvp.generatedPrimaryAmmoId = equipment.find((entry) => slotOf(entry) === slots.ammunition)?.id ?? null;
  state.pvp.generatedSpecWeaponId = inventory.find((entry) => SPEC_WEAPON_IDS.has(entry?.id ?? -1))?.id ?? null;
  const specAmmoIds = SPEC_AMMO_BY_WEAPON().get(state.pvp.generatedSpecWeaponId);
  state.pvp.generatedSpecAmmoId = specAmmoIds
    ? inventory.find((entry) => specAmmoIds.has(entry?.id ?? -1))?.id ?? null
    : null;
}

/**
 * Re-gears the way a PvP player does: the presets interface (::presets, which opens by itself after a death) and its
 * Load button, for the preset the account already holds (the plan's `pvpKit` setup put it there). The server's own
 * rules apply as for any player: not in the Wilderness, not in a fight. Returns true when the preset was loaded,
 * false when it could not be yet (the caller asks again on a later tick).
 */
function applyGeneratedPvpLoadout(player, state) {
  const S = server();
  recordKit(state);
  // A player using their own gear or a fixed minigame kit never loads a preset.
  if (state?.pvp?.ownGear || state?.pvp?.noPresets) return true;
  if (!player || !Briefing.isBot(S, player)) return false;
  if (S.client.read.target(player) || S.client.read.attacker(player)) {
    if (state?.pvp) state.pvp.loadoutPending = true;
    return false;
  }
  const client = S.client.read.client(player);
  if (!S.client.read.presetsOpen(player)) {
    client.say("::presets");
    if (state?.pvp) state.pvp.loadoutPending = true;
    return false;
  }
  client.sendClickComponent(S.data.server.presetsLoadButton());
  if (state?.pvp) {
    state.pvp.loadoutPending = false;
    state.pvp.nextVengeanceAttemptAt = 0;
  }
  S.client.read.log("bot_pvp_loadout_applied", { username: S.client.read.name(player), kitId: state?.pvp?.kitId ?? null });
  return true;
}

module.exports = {
  applyGeneratedPvpLoadout,
  kitAccountSetup,
  stateKitSetup,
  recordKit,
  needsLoadoutRestore,
  __testing: { dressKit, applyCosmeticSwaps, buildGeneratedKit, emptySlots },
};
