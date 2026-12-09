"use strict";

const { server, data } = require("./Game.ScriptBots");
const { getPvpProfile } = require("./PvpAssignment.ScriptBots");
const { archetypeCombatLevel } = require("./PvpTierLoadouts.ScriptBots");
const { getPvpLoadout, isLoadoutAvailable, PVP_LOADOUT_DEFINITIONS } = require("./PvpLoadoutRegistry.ScriptBots");
const { getWildernessHotspot } = require("./WildernessHotspotRegistry.ScriptBots");
const { SPEC_WEAPON_IDS } = require("./PvpCombatRuntimeCache.ScriptBots");

const BOT_LOADOUT_DEFINITIONS = PVP_LOADOUT_DEFINITIONS;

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
  if (!Array.isArray(entries)) throw new Error("[pvp bot loadouts] unknown pool " + name);
  return Object.freeze(entries.map((key) => itemId(key, "pool " + name)));
}

function itemId(key, label) {
  const id = data().items[key];
  if (!Number.isInteger(id)) throw new Error("[pvp bot loadouts] " + label + " has unknown ItemIdentifiers key " + key);
  return id;
}

function itemIds(keys, label) {
  if (!Array.isArray(keys)) throw new Error("[pvp bot loadouts] " + label + " must be an array");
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
    throw new Error("[pvp bot loadouts] unknown combat spell " + key);
  }
  return name;
}

function magicPackages(definitions, spellCount) {
  if (!Array.isArray(definitions)) throw new Error("[pvp bot loadouts] magic packages must be an array");
  return Object.freeze(definitions.map((definition) => {
    if (!Array.isArray(definition.spells) || definition.spells.length !== spellCount) {
      throw new Error("[pvp bot loadouts] " + definition.style + " has invalid spell list");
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

function matchesHotspotCombatBand(stats, state) {
  // Hotspot assignments carry their band; minigames (Castle Wars tiers) set one directly.
  const band = state?.pvp?.combatLevelRange ?? getWildernessHotspot(state?.pvp?.hotspotId)?.combatLevelRange;
  if (!band) return true;
  const level = archetypeCombatLevel(stats);
  return level >= band.min && level <= band.max;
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

function profileAllowedForArchetype(archetype, profile) {
  const allowedProfiles = Array.isArray(archetype?.minimumProfileIds)
    ? archetype.minimumProfileIds
    : null;
  if (allowedProfiles && allowedProfiles.length > 0) {
    return allowedProfiles.includes(profile?.id ?? "standard");
  }
  const minimumConfidenceTier = Number(archetype?.minimumConfidenceTier ?? 0);
  if (minimumConfidenceTier > 0) {
    return Number(profile?.confidenceTier ?? 2) >= minimumConfidenceTier;
  }
  return true;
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
    const id = spec === "magic_staff" ? magicPackage?.staffId : itemId(spec, "archetype item");
    return id != null && allowed(id) ? id : null;
  }
  if (spec.pool) {
    return choose(pool(spec.pool).filter(allowed));
  }
  if (spec.magicStaff) {
    const id = magicPackage?.staffId ?? itemId(spec.magicStaff, "archetype magicStaff");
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

function buildConfiguredEquipment(definition, magicPackage) {
  const canWear = (id) => data().canWearWithStats(definition.stats, id);
  const equipment = Object.values(definition.equipment ?? {})
    .map((spec) => resolveConfiguredItem(spec, magicPackage, canWear))
    .filter((entry) => entry != null);
  return applyCosmeticSwaps(equipment, canWear);
}

function buildConfiguredInventory(definition, magicPackage) {
  // Switches are worn mid-fight, so a pool only offers gear the build can wear, as equipment does.
  const wearable = (id) => (data().item(id)?.equipSlot ?? -1) < 0 || data().canWearWithStats(definition.stats, id);
  const inventory = [];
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

function buildConfiguredArchetype(definition) {
  if (!definition.equipment || !Array.isArray(definition.inventory)) {
    throw new Error("[pvp bot loadouts] incomplete archetype " + definition.id);
  }
  const autocastSpell = definition.autocastSpell == null
    ? null
    : spellName(definition.autocastSpell);
  return Object.freeze({
    id: definition.id,
    weight: Number(definition.weight),
    ...(definition.minimumProfileIds
      ? { minimumProfileIds: Object.freeze([...definition.minimumProfileIds]) }
      : {}),
    spellbook: String(definition.spellbook ?? "NORMAL").toLowerCase(),
    stats: Object.freeze([...definition.stats]),
    autocastSpell,
    resolveMagicPackage: definition.magic
      ? (profile, state) => resolveConfiguredMagicPackage(definition, profile, state)
      : null,
    equipment: (magicPackage) => buildConfiguredEquipment(definition, magicPackage),
    inventory: (magicPackage) => buildConfiguredInventory(definition, magicPackage),
  });
}

const ARCHETYPES = once(() => Object.freeze(Object.fromEntries(
  BOT_LOADOUT_DEFINITIONS.archetypes.map((definition) => [
    definition.id,
    buildConfiguredArchetype(definition),
  ])
)));

function getArchetypeChoices(loadoutId) {
  const loadout = getPvpLoadout(loadoutId);
  return (loadout?.archetypes ?? [])
    .map((archetypeId) => ARCHETYPES()[archetypeId])
    .filter((entry) => entry != null);
}

/**
 * The kit a PvP bot gears up with, plain data for sdk.server.applyKit: its loadout's archetype
 * (one its profile and hotspot allow), with the archetype's magic package and cosmetics rolled.
 */
function buildGeneratedKit(player, state) {
  const loadoutId = state?.pvp?.loadoutId ?? "edge_main_melee";
  const profile = getPvpProfile(state?.pvp?.profileId);
  // Loadout and profile are drawn independently at spawn. If no archetype is
  // valid for the selected profile, use a cheap generated fallback instead of
  // bypassing the profile gate and handing low-tier bots expensive gear.
  const eligible = (entry) => {
    const stats = [...entry.stats];
    if ((profile?.confidenceTier ?? 2) <= 1) stats[3] = Math.max(80, stats[3] - 5);
    return profileAllowedForArchetype(entry, profile) && matchesHotspotCombatBand(stats, state);
  };
  const allChoices = getArchetypeChoices(loadoutId);
  const gatedChoices = allChoices.filter((entry) =>
    eligible(entry)
  );
  const hotspot = getWildernessHotspot(state?.pvp?.hotspotId);
  const fallbackChoices = hotspot
    ? [...new Set(hotspot.allowedLoadouts.filter(isLoadoutAvailable)
      .flatMap((id) => getArchetypeChoices(id)))].filter(eligible)
    : getArchetypeChoices("budget_pk");
  const choices = gatedChoices.length > 0 ? gatedChoices : fallbackChoices;
  const savedArchetypeId = state?.pvp?.generatedArchetypeId ?? null;
  const archetype =
    choices.find((entry) => entry.id === savedArchetypeId) ?? weightedPick(choices);
  if (!archetype) {
    return null;
  }

  const stats = [...(archetype.stats ?? [99, 99, 99, 99, 99, 99, 99])];
  if ((profile?.confidenceTier ?? 2) <= 1) {
    stats[3] = Math.max(80, stats[3] - 5);
  }
  const magicPackage =
    typeof archetype.resolveMagicPackage === "function"
      ? archetype.resolveMagicPackage(profile, state, player)
      : null;
  const kit = {
    name: `PvP ${loadoutId}:${archetype.id}`,
    inventory: archetype.inventory(magicPackage, profile, state, player),
    equipment: archetype.equipment(magicPackage, profile, state, player),
    stats,
    spellbook: magicPackage?.spellbook ?? archetype.spellbook ?? "normal",
    autocast: magicPackage?.autocastSpell ?? archetype.autocastSpell ?? null,
  };

  return {
    kit,
    archetypeId: archetype.id,
    profileId: profile?.id ?? "standard",
    loadoutId,
  };
}

/** True when a PvP bot has nothing on, or is wearing armour but no weapon. */
function needsLoadoutRestore(player) {
  const items = player ? server().equipment(player) : [];
  if (!items.some((item) => (item?.id ?? 0) > 0)) {
    return true;
  }
  return !((items[data().slots.weapon]?.id ?? 0) > 0);
}

/** True when the bot wears nothing: a regear cannot disturb any fight. */
function hasNoEquipment(player) {
  return !server().equipment(player).some((item) => (item?.id ?? -1) > 0);
}

/** Leaves the named equipment slots of a kit empty (a minigame's bots wear no cape: the game gives its own). */
function emptySlots(kit, names) {
  if (!Array.isArray(names) || !names.length || !Array.isArray(kit?.equipment)) return;
  for (const name of names) {
    const slot = data().slots[name];
    if (Number.isInteger(slot) && slot < kit.equipment.length) kit.equipment[slot] = { id: -1, amount: 0 };
  }
}

function applyGeneratedPvpLoadout(player, state, options = {}) {
  const S = server();
  if (!player || !S.isBot(player)) {
    return false;
  }
  // A bot wearing nothing gears up even mid-fight: it has nothing to swap and would
  // otherwise stay naked forever in a hotspot that never lets it out of combat.
  if (
    !hasNoEquipment(player) &&
    (S.target(player) || S.attacker(player) || S.combatFollowing(player))
  ) {
    if (state?.pvp) state.pvp.loadoutPending = true;
    return false;
  }
  let generated;
  try {
    generated = buildGeneratedKit(player, state);
    if (generated?.kit) {
      // Other plugins adjust the kit before the bot loads it (Bounty Hunter's crater gear).
      S.ask("player-bots:pvp-loadout", { player, state, kit: generated.kit });
      emptySlots(generated.kit, state?.pvp?.emptySlots);
    }
  } catch (error) {
    if (state?.pvp) state.pvp.loadoutPending = true;
    S.log("bot_pvp_loadout_generation_failed", {
      username: S.name(player),
      error: String(error),
    });
    return false;
  }
  if (!generated?.kit) {
    if (state?.pvp) state.pvp.loadoutPending = true;
    S.log("bot_pvp_loadout_failed", {
      username: S.name(player),
      loadoutId: state?.pvp?.loadoutId ?? "edge_main_melee",
    });
    return false;
  }
  let applied = false;
  try {
    applied = S.applyKit(player, generated.kit);
  } catch (error) {
    S.log("bot_pvp_loadout_apply_error", {
      username: S.name(player),
      loadoutId: generated.loadoutId,
      archetypeId: generated.archetypeId,
      error: String(error),
    });
  }
  if (!applied) {
    if (state?.pvp) state.pvp.loadoutPending = true;
    S.log("bot_pvp_loadout_apply_failed", {
      username: S.name(player),
      loadoutId: generated.loadoutId,
      archetypeId: generated.archetypeId,
    });
    return false;
  }
  const slots = data().slots;
  const inventoryItems = S.inventory(player);
  const worn = S.equipment(player);
  const occupied = (slot) => (worn[slot]?.id ?? 0) > 0;
  if (!inventoryItems.some((item) => item == null) &&
      occupied(slots.shield) &&
      // Wielding into empty hands vacates the two-hander's own slot for the shield to fill,
      // so only a worn weapon being displaced costs a free slot here.
      occupied(slots.weapon) &&
      inventoryItems.some((item) => item && data().item(item.id)?.twoHanded)) {
    // Virtual eating never frees a slot to stow the shield during a two-handed switch.
    const foodSlot = inventoryItems.findIndex((item) => item && data().isFood(item.id));
    if (foodSlot >= 0) S.discardSlot(player, foodSlot, 1);
  }
  if (state?.pvp) {
    state.pvp.loadoutPending = false;
    const { equipment, inventory } = generated.kit;
    const slotOf = (entry) => data().item(entry?.id)?.equipSlot ?? -1;
    state.pvp.generatedArchetypeId = generated.archetypeId;
    state.pvp.generatedPrimaryWeaponId = equipment.find((entry) => slotOf(entry) === slots.weapon)?.id ?? null;
    state.pvp.generatedPrimaryAmmoId = equipment.find((entry) => slotOf(entry) === slots.ammunition)?.id ?? null;
    state.pvp.generatedSpecWeaponId = inventory.find((entry) => SPEC_WEAPON_IDS.has(entry?.id ?? -1))?.id ?? null;
    const specAmmoIds = SPEC_AMMO_BY_WEAPON().get(state.pvp.generatedSpecWeaponId);
    state.pvp.generatedSpecAmmoId = specAmmoIds
      ? inventory.find((entry) => specAmmoIds.has(entry?.id ?? -1))?.id ?? null
      : null;
    state.pvp.nextVengeanceAttemptAt = 0;
  }
  S.log("bot_pvp_loadout_applied", {
    username: S.name(player),
    loadoutId: generated.loadoutId,
    profileId: generated.profileId,
    archetypeId: generated.archetypeId,
  });
  return true;
}

module.exports = {
  applyGeneratedPvpLoadout,
  needsLoadoutRestore,
  __testing: { applyCosmeticSwaps, buildGeneratedKit, matchesHotspotCombatBand, emptySlots },
};
