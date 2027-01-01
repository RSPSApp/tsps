"use strict";

// sdk.data: the game's static definitions, which a player's client also has: prayer ids, the
// combat styles, equipment slots, item ids. Reading them is not a server fact, so this is not
// bot-only; it is a namespace of its own so scripts never reach into game classes for a constant.
//
// Combat styles are names: "melee", "ranged", "magic". Prayers are the game's ids (the numbers
// sdk.admin.prayerActive and the SDK's prayer clicks take); `prayers` maps each name to its id.

const Food = require("../../items/Food.plugin");
// Loaded on first use: the potions plugin is large and only a few scripts ask.
const potions = () => require("../../items/Potions.plugin");

const STYLES = Object.freeze(["melee", "ranged", "magic"]);

let built = null;
let tables = null;
let interfaceNames = null;

/** "ICE_BARRAGE" → "Ice Barrage": the name the cache's spell list (and the spellbook) uses. */
function displayName(key) {
  return key.toLowerCase().split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

/** A spellbook as its name: "normal", "ancient", "lunar" or "arceuus". */
function spellbookName(core, book) {
  const { MagicSpellbook } = core;
  if (book === MagicSpellbook.ANCIENT) return "ancient";
  if (book === MagicSpellbook.LUNAR) return "lunar";
  if (book === MagicSpellbook.ARCEUUS) return "arceuus";
  return "normal";
}

/** A special attack as data: its style, energy drain and damage multipliers. */
function specialRecord(core, special, weaponId) {
  if (!special) return null;
  const finisher = Number(special.getMetadata?.()?.finisherDamageMultiplier ?? 1);
  return Object.freeze({
    style: styleName(core, special.getCombatMethod?.()?.type?.()),
    drain: special.getDrainAmountForWeaponId(weaponId),
    strengthMultiplier: special.getStrengthMultiplier(),
    finisherDamageMultiplier: Number.isFinite(finisher) && finisher > 0 ? finisher : 1,
    healRatio: Number(special.getMetadata?.()?.healRatio ?? 0),
  });
}

const firedAs = new WeakMap();

/** What fires as each ammunition, by RangedData's own lookup: the arrow itself, and its poisoned, lit and seeking kind. */
function itemsFiredAs(core, ammunition) {
  if (!firedAs.has(core)) {
    const items = new Map();
    const count = core.CacheDefinitions.getCounts?.().items ?? 0;
    for (let id = 0; id < count; id++) {
      const fired = core.Ammunition.getForItem(id);
      if (!fired || core.ItemDefinition.forId(id)?.getEquipmentType?.()?.getSlot?.() !== core.Equipment.AMMUNITION_SLOT) continue;
      items.set(fired, [...(items.get(fired) ?? []), id]);
    }
    firedAs.set(core, items);
  }
  return firedAs.get(core).get(ammunition) ?? [];
}

/**
 * A ranged weapon as the wiki describes it: `ammo`, the distinct ids of the ammunition it fires, the
 * poisoned kinds too (RangedData, the table ranged combat fires from; empty for none listed); `selfAmmo`, it is its own ammunition (darts, knives, thrown axes); `distance` and `longRange`,
 * its attack range in tiles on the other styles and on Longrange, as combat works it out for the wielder (WeaponProfiles: the
 * item's profile, the cache's attack range, its weapon type; Longrange adds 2, capped at 10, only for a weapon that has a Longrange
 * style: a salamander reaches 1 on every style). Null for an item that is not one, and for an id that cannot be wielded (a noted
 * crossbow, a bank placeholder): RangedWeapon follows item aliases, but such an id has no weapon slot, cache range or weapon type.
 */
function rangedRecord(core, itemId) {
  const weapon = core.RangedWeapon?.forItem?.(itemId);
  if (!weapon) return null;
  const definition = core.ItemDefinition.forId(itemId);
  if (definition?.getEquipmentType?.()?.getSlot?.() !== core.Equipment.WEAPON_SLOT) return null;
  const weaponInterface = definition.getWeaponInterface?.();
  const distance = core.WeaponProfiles.itemAttackDistance(itemId, weaponInterface, 6);
  return Object.freeze({
    // Several RangedWeapon entries share a bolt list (the dragon-tier crossbows), so an id can repeat: each is listed once.
    ammo: Object.freeze([...new Set((weapon.getAmmunitionData?.() ?? []).flatMap((ammo) => [ammo.getItemId(), ...itemsFiredAs(core, ammo)]).filter((id) => Number.isInteger(id)))]),
    selfAmmo: Boolean(core.RangedWeapon.getSelfAmmo?.(itemId)),
    distance,
    longRange: core.WeaponProfiles.itemLongRangeDistance(itemId, weaponInterface, distance),
  });
}

/** A weapon's ticks between attacks on its normal styles (Rapid takes one less), as combat finds them; null for an item that is not one. */
function weaponSpeed(core, itemId, definition) {
  if (definition.getEquipmentType?.()?.getSlot?.() !== core.Equipment.WEAPON_SLOT) return null;
  const weaponInterface = definition.getWeaponInterface?.();
  return core.WeaponProfiles.itemAttackSpeed(itemId, weaponInterface, weaponInterface?.getSpeed?.() ?? null);
}

/** A CombatType as its name ("melee", "ranged", "magic"), or null. */
function styleName(core, type) {
  const { CombatType } = core;
  if (type === CombatType.MELEE) return "melee";
  if (type === CombatType.RANGED) return "ranged";
  if (type === CombatType.MAGIC) return "magic";
  return null;
}

/** The game's combat spells by display name, and their names by spell object and by id. */
function combatSpellTables(core) {
  const byName = new Map();
  const nameOf = new Map();
  const nameById = new Map();
  for (const [key, value] of Object.entries(core.CombatSpells)) {
    const spell = typeof value?.spellId === "function" ? value : value?.getSpell?.();
    if (!spell || typeof spell.spellId !== "function" || nameOf.has(spell)) continue;
    const name = displayName(key);
    byName.set(name, spell);
    nameOf.set(spell, name);
    nameById.set(spell.spellId(), name);
  }
  return { byName, nameOf, nameById };
}

/** The game's weapon interfaces (attack-style tabs) by object, as their names ("SHORTBOW", "STAFF"). */
function weaponInterfaceNames(core) {
  const names = new Map();
  for (const [key, value] of Object.entries(core.WeaponInterfaces)) {
    if (value && typeof value === "object" && !names.has(value)) names.set(value, key);
  }
  return names;
}

function build(core) {
  const { PrayerHandler, Equipment, ItemIdentifiers, SkillManager } = core;
  const prayers = {};
  for (const [key, value] of Object.entries(PrayerHandler)) {
    if (/^[A-Z][A-Z0-9_]*$/.test(key) && Number.isInteger(value)) prayers[key] = value;
  }
  const slots = {};
  for (const [key, value] of Object.entries(Equipment)) {
    const match = /^([A-Z]+)_SLOT$/.exec(key);
    if (match && Number.isInteger(value)) slots[match[1].toLowerCase()] = value;
  }
  const protecting = Object.freeze({
    melee: PrayerHandler.PROTECT_FROM_MELEE,
    ranged: PrayerHandler.PROTECT_FROM_MISSILES,
    magic: PrayerHandler.PROTECT_FROM_MAGIC,
  });
  const spells = combatSpellTables(core);
  const interfaces = weaponInterfaceNames(core);
  return Object.freeze({
    /** How long a game tick is, in milliseconds. */
    tickMs: Number(core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE ?? 600),
    /** The combat styles, by name. */
    styles: STYLES,
    /** Every prayer's id by its name (PROTECT_FROM_MELEE, PIETY...). */
    prayers: Object.freeze(prayers),
    /** The overhead prayers (protections, Retribution, Redemption, Smite): only one is on at a time. */
    overheadPrayers: Object.freeze([...PrayerHandler.OVERHEAD_PRAYERS]),
    /** The protection prayers a prayer-disable takes away: the three protections and the Dampens. */
    protectionPrayers: Object.freeze([...PrayerHandler.PROTECTION_PRAYERS]),
    /** The protection prayer against a combat style ("melee", "ranged", "magic"). */
    protectingPrayer(style) {
      const id = protecting[style];
      if (id === undefined) throw new Error(`Invalid combat style: ${style}`);
      return id;
    },
    /** Equipment slot numbers by name: head, cape, amulet, weapon, body, shield, leg, hands, feet, ring, ammunition. */
    slots: Object.freeze(slots),
    /** Item ids by their identifier name (SHARK, SARADOMIN_BREW_4_...). */
    items: ItemIdentifiers,
    /**
     * Ids by their cache name, as a client's cache has them (null when unknown): `varbit("br_saferadius")`,
     * `varp(name)`, `component("br_overlay:kill_count")` (packed group << 16 | child), `interface(name)`,
     * `loc(name)`, `npc(name)`, `obj(name)`, `inv(name)` (an inventory, for getWidgetItems). For reading what the game shows (getVarbit, getWidgetText)
     * and finding its locs, NPCs and items.
     */
    cache: Object.freeze({
      varbit: (name) => core.CacheDefinitions.getVarbitId?.(name) ?? null,
      varp: (name) => core.CacheDefinitions.getVarpId?.(name) ?? null,
      component: (name) => core.CacheDefinitions.getComponentId?.(name) ?? null,
      interface: (name) => core.CacheDefinitions.getInterfaceId?.(name) ?? null,
      loc: (name) => core.CacheDefinitions.getLocId?.(name) ?? null,
      npc: (name) => core.CacheDefinitions.getNpcId?.(name) ?? null,
      obj: (name) => core.CacheDefinitions.getObjId?.(name) ?? null,
      inv: (name) => core.CacheDefinitions.getInventoryId?.(name) ?? null,
      /**
       * A loc's cache type as the client's cache holds it, or null: `{ id, name, actions, sizeX, sizeY, mapSceneId, mapFunctionId,
       * transforms, transformVarbit, transformVarp }` (transforms: a multi-loc's variants, else null; which one shows is the client's
       * own varbit or varp). What a client's Quest Helper passes to the evaluator (actions.questHelper).
       */
      locType: (id) => {
        if (!Number.isInteger(id) || id < 0) return null;
        let loc;
        try { loc = core.CacheDefinitions.getObject(id); } catch { return null; }
        if (!loc) return null;
        return Object.freeze({ id, name: loc.name ?? null, actions: [...(loc.actions ?? [])], sizeX: loc.sizeX ?? 1, sizeY: loc.sizeY ?? 1,
          mapSceneId: loc.mapSceneId ?? -1, mapFunctionId: loc.mapFunctionId ?? -1, transforms: Array.isArray(loc.transforms) ? [...loc.transforms] : null,
          transformVarbit: loc.transformVarbit ?? -1, transformVarp: loc.transformVarp ?? -1 });
      },
      /**
       * The emote tab, in its order: `{ index, name, sprite, loopFirst }` each, from the enums the tab's own scripts name and draw
       * an emote with (1000 and 1001). `loopFirst`: its first option is Loop, not Perform (4998 and 4999, scripts 4105 and 4106). `index` is what write.emote takes. Whether an emote is unlocked is not said: a locked one clicked
       * answers with a message, as a player finds out.
       */
      emotes: () => {
        const values = (id) => core.CacheDefinitions.getEnumValues(id);
        const sprites = values(1001), loops = values(4999), loopLeads = values(4998);
        const on = (flags, index) => Number(flags.get(index) ?? 0) === 1;
        return [...values(1000)].map(([index, name]) => Object.freeze({ index: Number(index), name: String(name), sprite: Number(sprites.get(index) ?? -1), loopFirst: on(loops, index) && on(loopLeads, index) }))
          .sort((a, b) => a.index - b.index);
      },
      /** A varbit's bits in its varp, as the client's cache holds them: `{ varp, lsb, msb }`, or null. */
      varbitType: (id) => {
        if (!Number.isInteger(id) || id < 0) return null;
        let bits;
        try { bits = core.CacheDefinitions.getVarbit(id); } catch { return null; }
        const varp = bits?.baseVar ?? bits?.varp, lsb = bits?.startBit ?? bits?.lsb, msb = bits?.endBit ?? bits?.msb;
        return Number.isInteger(varp) && Number.isInteger(lsb) && Number.isInteger(msb) ? Object.freeze({ varp, lsb, msb }) : null;
      },
    }),
    /** Map object ids by their identifier name (WILDERNESS_DITCH, ...), from the cache dump. */
    objects: core.ObjectIdentifiers,
    /**
     * The combat level of a stat line `[attack, defence, strength, hitpoints, ranged, prayer, magic]`,
     * by the game's formula.
     */
    combatLevel: (levels) => SkillManager.calculateCombatLevel(levels),
    /**
     * An item's definition as a client knows it: `{ id, name, bonuses, twoHanded, stackable, equipSlot,
     * weaponInterface, value, actions, members }`. members is true for a members-only item;
     * actions are its inventory options ("Wield", "Eat"; null for an empty one); value is its Grand Exchange price; bonuses is the equipment stat line (stab, slash, crush, magic, ranged
     * attack; their defences; melee, ranged, magic strength; prayer); equipSlot is -1 for an item
     * that is not worn; weaponInterface names a weapon's attack-style tab ("SHORTBOW"), else null; tradeable is whether players can trade it, onGrandExchange whether the Exchange takes it (burnt fish: only the first); attackSpeed is a weapon's ticks
     * between attacks (a scimitar 4, a two-handed sword 7), else null; ranged is a ranged weapon's
     * ammunition and range, as the wiki lists them (`{ ammo, selfAmmo, distance, longRange }`: a shortbow fires bronze and iron
     * arrows), else null; potion is what a dose of an antifire or a poison cure does, as the wiki lists it (`{ antifireTicks, superAntifire }`:
     * how long it lasts and whether it stops dragonfire outright; `{ curesPoison: true }`), else null.
     */
    item(itemId) {
      // Read fresh: plugins fill definitions in (weapon interfaces) after the cache loads.
      if (!Number.isInteger(itemId) || itemId <= 0) return null;
      const definition = core.ItemDefinition.forId(itemId);
      return definition ? {
        id: itemId,
        name: definition.getName?.() ?? null,
        bonuses: definition.getBonuses?.() ?? [],
        twoHanded: definition.isDoubleHanded?.() === true,
        stackable: definition.isStackable?.() === true,
        tradeable: definition.isPlayerTradeable?.() === true,
        onGrandExchange: definition.isTradeable?.() === true,
        equipSlot: definition.getEquipmentType?.()?.getSlot?.() ?? -1,
        weaponInterface: interfaces.get(definition.getWeaponInterface?.()) ?? null,
        attackSpeed: weaponSpeed(core, itemId, definition),
        value: Number(definition.getGrandExchangeValue?.() ?? 0),
        actions: [...(core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [])],
        members: core.CacheDefinitions.getItem(itemId)?.isMembers === true,
        ranged: rangedRecord(core, itemId),
        potion: require("./DataServer.PlayerSdk").potionEffect(itemId),
      } : null;
    },
    /** Whether an item is a bank note, which a client draws on a slip of paper: it has the item's name and none of its uses. */
    isBankNote: (itemId) => core.ItemDefinition.forId(itemId)?.isNoted?.() === true,
    /**
     * Whether a wearer with these seven combat levels (attack ... magic) meets an item's wear requirements. With `questDone(name)`,
     * the quest it is worn after too (a rune platebody, a dragon scimitar); without it only the levels are judged.
     * Part of a quest, or training, is not judged either: the game also asks for that before some items (hastae, the dragonfire
     * shield, the comp ogre bow, the gadderhammer, the Recipe for Disaster weapons).
     */
    canWearWithStats(stats, itemId, questDone = null) {
      const quest = questDone ? require("./DataServer.PlayerSdk").wearQuest(itemId) : null;
      if (quest && !questDone(quest)) return false;
      return require("../../modes/pvp/Presets.PvpMode").canWearAtStats(stats, itemId);
    },
    /**
     * A combat spell by its name ("Ice Barrage", "Teleblock"): `{ name, id, spellbook, level }`;
     * null if there is none by that name.
     */
    combatSpell(name) {
      const spell = spells.byName.get(name);
      return spell ? Object.freeze({
        name, id: spell.spellId(), spellbook: spellbookName(core, spell.getSpellbook()), level: spell.levelRequired(),
      }) : null;
    },
    /**
     * The special attack of a weapon: `{ style, drain, strengthMultiplier,
     * finisherDamageMultiplier, healRatio }` (drain: special energy it takes, in percent; healRatio: how much of its damage
     * heals the wielder, 0 for most); null if none.
     */
    special(weaponId) {
      return Number.isInteger(weaponId) && weaponId > 0 ? specialRecord(core, core.CombatSpecial.getForWeaponId(weaponId), weaponId) : null;
    },
    /** A combat spell's name by its id, or null. */
    combatSpellName(spellId) {
      return spells.nameById.get(spellId) ?? null;
    },
    /** A potion dose item's potion name ("Super restore", "Prayer potion"), or null if not a potion. */
    potionName: (itemId) => potions().getPotionName(itemId),
    /** Whether an item is food (eaten from the inventory). */
    isFood: (itemId) => Food.isFoodItem(itemId),
    /** Whether an item is a combo food (karambwan): it has a food timer of its own, so it follows a normal bite in the same tick. */
    isComboFood: (itemId) => Food.isComboFoodItem(itemId),
    /** An item's next bite: `{ food, bite }`, the food's definition (`food.heal`...) and which bite it is; null if not food. */
    foodBite: (itemId) => Food.foodBite(itemId),
    /** The ticks a bite of that food holds the eater (`eatDelay(foodBite(id).food, foodBite(id).bite)`). */
    eatDelay: (food, bite) => Food.eatDelay(food, bite),
  });
}

/** The game's own spell object for a combat spell name (the SDK's use, for casting and autocasting). */
function combatSpellObject(name) {
  gameData();
  return tables.byName.get(name) ?? null;
}

/** The game's teleport spell of that name ("Varrock Teleport"; the standard and Ancient spellbooks), in the shape of a combat spell's costs. */
function teleportSpellObject(name) {
  const key = String(name ?? "").trim().toLowerCase();
  const found = require("../runtime/Queries.PlayerSdk").coreApi().SpellTeleports?.getTeleportDestinations().find((spell) => spell.name === key);
  if (!found) return null;
  return { getSpellbook: () => found.spellbook, levelRequired: () => found.level, itemsRequired: () => found.runes, equipmentRequired: () => [] };
}

/** A game combat spell object's name (the SDK's use). */
function combatSpellNameOf(spell) {
  gameData();
  return spell ? tables.nameOf.get(spell) ?? null : null;
}

/** A game weapon interface object's name (the SDK's use). */
function weaponInterfaceName(weaponInterface) {
  gameData();
  return weaponInterface ? interfaceNames.get(weaponInterface) ?? null : null;
}

/** The definitions, built on first use from the game's own tables. */
function gameData() {
  if (!built) {
    const core = require("../runtime/Queries.PlayerSdk").coreApi();
    tables = combatSpellTables(core);
    interfaceNames = weaponInterfaceNames(core);
    built = build(core);
  }
  return built;
}

module.exports = {
  gameData, STYLES, combatSpellObject, teleportSpellObject, combatSpellNameOf,
  /** Every combat spell's name, as combatSpellObject knows them. */
  combatSpellNames: () => { gameData(); return [...tables.byName.keys()]; }, weaponInterfaceName, spellbookName, specialRecord, styleName,
};
