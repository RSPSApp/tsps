"use strict";

// The `queries` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Combat

const { combatSpellObject, teleportSpellObject, weaponInterfaceName } = require("../../data/Data.PlayerSdk");
const { MULTI_ICON_VARBIT, SLOT_UPGRADE_VARBITS, STRENGTH_BONUS_INDEX, UNLOCK_VARBITS, areaManager, clientPlayer, locationOf } = require("../../runtime/Queries.PlayerSdk").shared;
const { clientEquipment, track } = require("../../runtime/Sdk.PlayerSdk").shared;

/** The ticks a bite or a dose keeps the next one from going down. */
const CONSUME_TICKS = 3;

/** Tiles a powered staff casts over, and what the Longrange style adds. */
const POWERED_STAFF_REACH = 7;
const LONGRANGE_EXTRA = 2;
/** The attack bonuses in the order of the equipment screen. */
const ATTACK_TYPES = Object.freeze(["stab", "slash", "crush", "magic", "ranged"]);

/** The style the client chose of its weapon's: varp 43 holds its button (0 to 3), and a weapon of three styles has no button 2. */
function chosenStyle(weaponInterface, view) {
  const chosen = view.widgets.vars.varps[43] ?? 0;
  return Object.values(weaponInterface.getFightType?.() ?? {}).find((type) => type.getChildId() === chosen) ?? null;
}

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesQueriesCombat {
  /**
   * Whether the player could switch a prayer (by id) on now: it has Prayer points, the Prayer and Defence levels, and the
   * unlock its slot needs as the prayer book shows it (the Knight Waves, a prayer scroll).
   */
  canPray(handle, prayerId) {
    const { PrayerData, PrayerHandler } = this.core;
    const data = PrayerData.prayerData.get(prayerId);
    if (!data || this.level(handle, "prayer") <= 0) return false;
    // The unlocks the prayer book greys slots out by: the varbits the server sends this client
    // (PrayerUnlocks syncUnlocks, which also sends "unlocked" wherever a mode hands them out).
    // Area and fight bans are left to the game's refusal when the player clicks.
    const view = this._clientState(handle);
    const varbit = (id) => require("../mirror/ClientView.PlayerSdk").varbitOf(view.widgets.vars, id);
    let requirement = data.requirement;
    if (view) {
      const locked = UNLOCK_VARBITS.find(([name]) => PrayerData[name] === data);
      if (locked && varbit(locked[1]) !== (locked[2] ?? 1)) return false;
      // A read Deadeye / Mystic Vigour scroll turns the Eagle Eye / Mystic Might slot into the upgrade, at its level.
      const upgrade = SLOT_UPGRADE_VARBITS.find(([slot]) => PrayerHandler[slot] === data.prayerId);
      if (upgrade && varbit(upgrade[1]) === 1) requirement = upgrade[2];
    }
    if (this.maxLevel(handle, "prayer") < requirement) return false;
    // deadman_remove_prayer_def_req (10949): no Defence level for Chivalry, Rigour and Augury.
    if (view && varbit(10949) === 1 && [PrayerData.CHIVALRY, PrayerData.RIGOUR, PrayerData.AUGURY].includes(data)) return true;
    const defence = data === PrayerData.CHIVALRY ? 65 : [PrayerData.PIETY, PrayerData.RIGOUR, PrayerData.AUGURY].includes(data) ? 70 : 0;
    return this.maxLevel(handle, "defence") >= defence;
  }

  /** The attack-style tab of the weapon the player wields ("SHORTBOW", "STAFF", "UNARMED"...; sdk.data.item's names), or null. */
  weaponInterface(handle) {
    const weapon = this._wornWeapon(handle);
    if (weapon !== undefined) {
      const definition = weapon > 0 ? this.core.ItemDefinition.forId(weapon) : null;
      return weaponInterfaceName(definition?.getWeaponInterface?.() ?? this.core.WeaponInterfaces.UNARMED);
    }
    return weaponInterfaceName(this._srv(handle)?.getWeapon?.() ?? null);
  }

  /** Whether the player wields a staff (it may autocast). */
  staffEquipped(handle) {
    const weapon = this._wornWeapon(handle);
    if (weapon !== undefined) {
      const definition = weapon > 0 ? this.core.ItemDefinition.forId(weapon) : null;
      return weapon > 0 && this.core.Equipment.canAutocastWith(definition?.getWeaponInterface?.() ?? this.core.WeaponInterfaces.UNARMED) === true;
    }
    return this._srv(handle)?.getEquipment?.()?.hasStaffEquipped?.() === true;
  }

  /**
   * The player's max hit with its gear now, by the game's formula: "melee" or "ranged" (no
   * special), or "volatile" (the Volatile nightmare staff special's base, before magic bonus).
   */
  maxHit(handle, kind) {
    // The wiki's formula on what the client has: current levels, the prayers on and the worn gear's stats. Gear set effects
    // (void, slayer helmet) are not part of it.
    const core = this.core;
    const lit = (id) => this.prayerActive(handle, id);
    const P = core.PrayerHandler;
    if (kind === "volatile") return Math.min(Math.floor((this.level(handle, "magic") * 263) / 449 + 1), 58);
    if (kind !== "melee" && kind !== "ranged") throw new Error(`No max hit kind ${kind}`);
    const percent = kind === "melee"
      ? (lit(P.PIETY) ? 123 : lit(P.CHIVALRY) ? 118 : lit(P.ULTIMATE_STRENGTH) ? 115 : lit(P.SUPERHUMAN_STRENGTH) ? 110 : lit(P.BURST_OF_STRENGTH) ? 105 : 100)
      : (lit(P.RIGOUR) ? 123 : lit(P.EAGLE_EYE) ? 115 : lit(P.HAWK_EYE) ? 110 : lit(P.SHARP_EYE) ? 105 : 100);
    const view = this._clientState(handle);
    let styleBonus = 0;
    if (kind === "melee" && view) {
      const weaponId = this._wornWeapon(handle) ?? -1;
      const weaponInterface = (weaponId > 0 ? core.ItemDefinition.forId(weaponId) : null)?.getWeaponInterface?.() ?? core.WeaponInterfaces.UNARMED;
      const style = chosenStyle(weaponInterface, view)?.getStyle?.();
      styleBonus = style === core.FightStyle.AGGRESSIVE ? 3 : style === core.FightStyle.CONTROLLED ? 1 : 0;
    }
    const level = this.level(handle, kind === "melee" ? "strength" : "ranged");
    const effective = Math.floor((level * percent) / 100) + styleBonus + 8;
    return Math.floor((effective * (this.strengthBonus(handle, kind) + 64) + 320) / 640);
  }

  /** The player's strength bonus for a style (melee strength, ranged strength, magic damage %), from its gear. */
  strengthBonus(handle, style) {
    const index = STRENGTH_BONUS_INDEX[style === "melee" ? 0 : style === "ranged" ? 1 : 2];
    let total = 0;
    for (const item of this.equipment(handle)) if (item && item.id > 0) total += Number(this.core.ItemDefinition.forId(item.id)?.getBonuses?.()?.[index] ?? 0);
    return total; // the worn gear's strength stats (item data), summed as the equipment screen shows them
  }

  /**
   * How the player attacks this tick: `{ style, distance }`, the style of its combat method now
   * (a spell, a special, its weapon) and the distance it attacks from.
   */
  attackReach(handle) {
    const core = this.core;
    const weaponId = this._wornWeapon(handle) ?? -1;
    const weaponDefinition = weaponId > 0 ? core.ItemDefinition.forId(weaponId) : null;
    const weaponInterface = weaponDefinition?.getWeaponInterface?.() ?? core.WeaponInterfaces.UNARMED;
    const view = this._clientState(handle);
    // The attack style the client chose (varp 43 picks one of the weapon's styles); a stranger's is not shown.
    const fightType = view ? chosenStyle(weaponInterface, view) : null;
    const slots = [];
    slots[core.Equipment.WEAPON_SLOT] = { getId: () => weaponId, getDefinition: () => weaponDefinition };
    const player = clientPlayer({
      getEquipment: () => ({ getItems: () => slots }),
      getWeapon: () => weaponInterface,
      getFightType: () => fightType,
    });
    if (this.casting(handle) || (view && this.autocastSpell(handle))) return { style: "magic", distance: 10 };
    // A powered staff (a trident) casts its own spell, a tile or two farther on Longrange.
    if (weaponInterface === core.WeaponInterfaces.POWERED_STAFF) {
      return { style: "magic", distance: POWERED_STAFF_REACH + (fightType?.getStyle?.() === core.FightStyle.DEFENSIVE ? LONGRANGE_EXTRA : 0) };
    }
    const profile = core.WeaponProfiles.get(player);
    if (profile?.projectiles) return { style: "ranged", distance: core.WeaponProfiles.attackDistance(player, 6) };
    return { style: "melee", distance: core.WeaponProfiles.meleeAttackDistance(player, 1) };
  }

  /** Ticks until the player's next attack is ready. */
  attackDelay(handle) {
    const view = this._clientState(handle);
    const timer = view?.attackTimer;
    if (!timer) return 0;
    return Math.max(0, timer.remaining - (this.core.World.getProcessCycle() - timer.tick)); // the attack timer the server sent
  }

  /** Whether the player meets an item's requirements to wear it. */
  canWear(handle, itemId) {
    const definition = this.core.ItemDefinition.forId(itemId);
    if (!definition) return false;
    const view = this._clientState(handle);
    const levels = {
      getSkillManager: () => ({
        getMaxLevel: (skill) => view?.skills.get(skill.getIndex())?.max ?? 1,
        getCombatLevel: () => this._combatLevel(handle),
      }),
    };
    return this.core.EquipmentRequirements.getUnmet(levels, definition) == null;
  }

  /**
   * Whether the player can cast a combat or teleport spell (by name) now: the spellbook it is in, the Magic
   * level, and the runes and equipment the spell takes (a staff's runes count).
   */
  canCast(handle, spellName) {
    const spell = combatSpellObject(spellName) ?? teleportSpellObject(spellName);
    if (!spell) return false;
    const book = this.core.MagicSpellbook[String(this.spellbook(handle)).toUpperCase()];
    const container = (list) => ({
      getItems: () => list,
      containsAllItem: (items) => (items ?? []).every((need) => list.filter((item) => item?.id === need.getId()).reduce((sum, item) => sum + item.amount, 0) >= need.getAmount()),
    });
    const bag = this.inventory(handle).filter(Boolean);
    const equipment = this.equipment(handle);
    const worn = equipment.filter(Boolean);
    // A client can check base costs and the worn staff. Server payment hooks need a real player.
    const supplied = require("../../../items/ElementalStaves.plugin").staffRunes(equipment[this.core.Equipment.WEAPON_SLOT]?.id);
    const player = clientPlayer({ getSpellbook: () => book, getInventory: () => container(bag), getEquipment: () => container(worn) });
    return spell.getSpellbook() === book &&
      spell.levelRequired() <= this.level(handle, "magic") &&
      container(bag).containsAllItem((spell.itemsRequired(player) ?? []).filter(item => item && !supplied.includes(item.getId()))) &&
      container(worn).containsAllItem(spell.equipmentRequired(player) ?? []);
  }

  /** Whether the player's next attack will be ready within `ticks` ticks. */
  attackReadyIn(handle, ticks) {
    return this.attackDelay(handle) <= Math.max(0, ticks | 0);
  }

  /**
   * Whether an action of this kind was just done and cannot be repeated yet, from what the client saw: "food" and "potion" (an item left the
   * inventory under the eating animation, and a click now would still come within its 3 ticks; a potion is an item named with its dose), "stun" (the "You've been stunned!" line within 5 ticks).
   */
  onCooldown(handle, kind) {
    const player = this._srv(handle);
    if (!player) return false;
    const World = this.core.World;
    const view = require("../mirror/ClientView.PlayerSdk").track(player, World);
    const now = World.getProcessCycle();
    if (kind === "stun") return view.chat.some((line) => now - line.tick <= 5 && /you've been stunned/i.test(line.text ?? ""));
    if (kind !== "food" && kind !== "potion") throw new Error(`No cooldown named ${kind}`);
    // What is clicked now, the server handles on its next tick.
    if (now + 1 - view.animatedAt >= CONSUME_TICKS) return false;
    const isPotion = (id) => /\(\d\)$/.test(String(this.core.ItemDefinition.forId(id)?.getName?.() ?? ""));
    // A spell's runes and a drawn weapon leave the inventory under an animation too, in the same turn as a bite or after it.
    const isFood = (id) => !isPotion(id) && require("../../data/Data.PlayerSdk").gameData().isFood(id);
    return view.consumed.some((used) => now + 1 - used.tick < CONSUME_TICKS && (kind === "potion" ? isPotion : isFood)(used.id));
  }

  /** Whether the player is standing in a multi-combat area. */
  inMulti(handle) {
    const view = this._clientState(handle);
    if (view) return require("../mirror/ClientView.PlayerSdk").varbitOf(view.widgets.vars, MULTI_ICON_VARBIT) === 1; // the multi-combat icon the server sends the client
    const tile = this.location(handle);
    if (!tile) return false;
    const location = locationOf(this.core, tile);
    return areaManager().get(location)?.isMulti?.() === true || this.core.Wilderness.isMulti(tile.x, tile.y, tile.z);
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkQueriesCombat {
  /**
   * The selected attack style: its combat-tab button (slot) and fight type name; `styles` are all the weapon has, each
   * `{ slot, name, attack, stance }`: what it attacks with (stab, slash, crush, ranged, magic) and how (accurate,
   * aggressive, defensive, controlled), as hovering its button tells.
   */
  getCombatStyle() {
    const p = this.player();
    const view = track(p, this.core.World);
    const weapon = clientEquipment(p, this.core.World)[this.core.Equipment.WEAPON_SLOT]?.id ?? -1;
    const weaponInterface = (weapon > 0 ? this.core.ItemDefinition.forId(weapon) : null)?.getWeaponInterface?.() ?? this.core.WeaponInterfaces.UNARMED;
    const fightType = chosenStyle(weaponInterface, view);
    const nameOf = (kinds, wanted) => Object.entries(kinds ?? {}).find(([, value]) => value === wanted)?.[0] ?? null;
    const styles = Object.values(weaponInterface.getFightType?.() ?? {}).map((type) => ({
      slot: type.getChildId(), name: nameOf(this.core.FightType, type),
      attack: ATTACK_TYPES[type.getBonusType()] ?? null, stance: nameOf(this.core.FightStyle, type.getStyle())?.toLowerCase() ?? null,
    }));
    return { slot: fightType?.getChildId?.() ?? null, name: nameOf(this.core.FightType, fightType), styles };
  }
}

module.exports = { Queries: QueriesQueriesCombat, Sdk: SdkQueriesCombat };
