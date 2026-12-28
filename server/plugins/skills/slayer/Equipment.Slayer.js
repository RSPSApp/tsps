"use strict";

/**
 * Protective Slayer equipment (data/slayer-gear.json, from the Wiki):
 * - A monster that punishes the unprotected (banshees without earmuffs, dust devils without a
 *   facemask...) lands its hit, at its unprotected max, and drains stats (a fever spider diseases). Wall beasts only
 *   grab the unprotected (WallBeast.Slayer.js).
 * - Kurask and turoth only take damage from leaf-bladed weapons, broad ammunition and Magic Dart.
 * - A harpie bug swarm is only harmed with a lit bug lantern worn, a warped creature with the crystal
 *   chime in the inventory.
 * - A thrall deals those its owner lacks the item for, and a Vyrewatch Sentinel, no damage ("magic:thrall-attack").
 * Content may give a Slayer helmet's protection without one ("slayer:helmet", a league relic).
 */
const GEAR = require("../data/slayer-gear.json");
const { attackWeaponName } = require("../../combat/effects/AttackWeapon");

let core = null;
let api = null;
/** The protection every Slayer helmet gives (data/slayer-gear.json). */
const HELMET = "Slayer helmet";
/** The goggles' own protection; a helmet carries it once A Porcine of Interest is complete. */
const GOGGLES = "Reinforced goggles";
const GOGGLES_QUEST = "a_porcine_of_interest";
const byName = new Map();
const immuneNames = new Set(GEAR.immune.names);
const thrallImmuneNames = new Set(GEAR.thrallImmune);
/** Per id where only some forms of a name are immune (the Vyrewatch's levels). */
const thrallImmuneIds = new Set(GEAR.thrallImmuneIds ?? []);

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  // A grab monster's own unit punishes the grab; its normal attacks are ordinary (Wiki: Wall beast).
  for (const monster of GEAR.monsters) if (!monster.grab) for (const name of monster.names) byName.set(name, monster);
}

function npcName(npc) {
  return (npc?.getCurrentDefinition?.() ?? npc?.getDefinition?.())?.getName?.() ?? "";
}

function equippedNames(player) {
  return itemNames(player.getEquipment?.());
}

/** Every recolour of the Slayer helmet, imbued or not, has the plain helmet's protection (Wiki: Slayer helmet). */
function isSlayerHelmet(name) {
  return name.toLowerCase().includes("slayer helmet");
}

/**
 * Whether the player is protected from `monster`. A helmet counts for the goggles' protection once
 * A Porcine of Interest is done: the Wiki has every existing helmet gain the pair at completion
 * (A Porcine of Interest: "Existing slayer helmets will have reinforced goggles added to them";
 * Sourhog: "It requires reinforced goggles to kill, or a Slayer helmet after the quest"), and live
 * objects carry no per-item state to record it — the cache has no goggles varbit — so quest
 * completion is the only state there is. Before the quest a helmet gives no such protection.
 */
function protectedFrom(player, monster) {
  const names = equippedNames(player);
  const helmetCounts = !monster.protection.includes(GOGGLES) || gogglesGiven(player);
  const covered = monster.protection.some((prefix) => names.some((name) =>
    prefix === HELMET ? helmetCounts && isSlayerHelmet(name) : name.startsWith(prefix)));
  return covered || (helmetCounts && monster.protection.includes(HELMET) && helmetGiven(player));
}

/** Whether A Porcine of Interest is complete ("quest:is-complete", QuestRuntime). */
function gogglesGiven(player) {
  const request = { player, key: GOGGLES_QUEST, complete: false };
  api?.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Whether content gives the player a Slayer helmet's effects without one ("slayer:helmet", a league relic). */
function helmetGiven(player) {
  const request = { player, worn: null };
  api?.emitCustomEvent("slayer:helmet", request);
  return request.worn === "imbued" || request.worn === "plain";
}

/** The monster's rule when it attacks this player unprotected, or null. */
function unprotectedRule(attacker, target) {
  if (!attacker?.isNpc?.() || !target?.isPlayer?.()) return null;
  const monster = byName.get(npcName(attacker));
  return monster && !protectedFrom(target, monster) ? monster : null;
}

function hitRoll(event) {
  const monster = unprotectedRule(event.attacker, event.target);
  if (!monster) return;
  event.forceAccurate = true;
  if (monster.hit || monster.hitRange || monster.hitHitpointsPercent) event.forceMaxHit = true;
  if (monster.bypassPrayer) event.bypassProtectionPrayer = true;
}

/**
 * A landed unprotected hit is the monster's unprotected max (run after prayers). It never lowers a
 * hit already above it: the Leagues VI Echo Thermonuclear smoke devil's shots (48-62, rsprox.net
 * 1161) would otherwise do less to a bare face than to a masked one.
 */
function incomingDamage(victim, hitDamage, context = {}) {
  const monster = unprotectedRule(context.attacker, victim);
  const damage = monster ? unprotectedHit(monster, victim) : 0;
  if (damage && damage > (hitDamage.getDamage?.() ?? 0)) hitDamage.setDamage(damage);
}

/** The damage an unprotected player takes from this monster's hit, 0 when the rule sets none. */
function unprotectedHit(monster, player) {
  if (monster.hit) return monster.hit;
  if (monster.hitRange) {
    const [low, high] = monster.hitRange;
    return low + Math.floor(Math.random() * (high - low + 1));
  }
  if (monster.hitHitpointsPercent) {
    const level = player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
    return Math.max(1, Math.floor((level * monster.hitHitpointsPercent) / 100));
  }
  return 0;
}

function hitResolved({ attacker, target }) {
  const monster = unprotectedRule(attacker, target);
  if (!monster) return;
  drain(target, monster);
  if (monster.forceChat) target.forceChat?.(monster.forceChat);
  // Its attacks come faster than disease steps, so a repeat leaves the running clock be.
  if (monster.disease && target.getHitpoints() > 0) {
    api?.emitCustomEvent("disease:inflict", { player: target, value: monster.disease, keepClock: true });
  }
}

function drain(player, monster) {
  const skills = player.getSkillManager();
  const set = (name, level) => {
    const skill = core.Skill[name];
    skills.setCurrentLevel(skill, Math.max(0, Math.min(skills.getCurrentLevel(skill), level)), true);
  };
  for (const [name, how] of Object.entries(monster.drainTo ?? {})) {
    set(name, how === "all" ? 0 : Math.floor(skills.getCurrentLevel(core.Skill[name]) / 2));
  }
  for (const name of monster.drain ?? []) {
    const skill = core.Skill[name];
    const basis = monster.drainOfCurrent ? skills.getCurrentLevel(skill) : skills.getMaxLevel(skill);
    const amount = Math.max(1, Math.floor(basis * (monster.drainPercent ?? 10) / 100));
    set(name, skills.getCurrentLevel(skill) - amount);
  }
}

/** Whether this attack can hurt a kurask or turoth, by the weapon, ammunition or spell it was made with. */
function hurtsImmune(player, hit) {
  const { CombatType, Equipment, CombatSpells } = core;
  const type = hit.getCombatType?.();
  if (type === CombatType.MAGIC) {
    const spell = hit.getSpell?.() ?? player.getCombat().getSelectedSpell?.() ?? player.getCombat().getPreviousCast?.();
    return GEAR.immune.spells.some((name) => CombatSpells[name] === spell);
  }
  if (type === CombatType.RANGED) {
    const fired = hit.getFiredRangedShot?.();
    const shot = fired ? fired.ammo : player.getEquipment().getItems()[Equipment.AMMUNITION_SLOT];
    const ammo = shot && shot.getId() > 0 ? String(core.ItemDefinition.forId(shot.getId())?.getName?.() ?? "").toLowerCase() : "";
    return GEAR.immune.ammo.some((word) => ammo.includes(word));
  }
  const weapon = attackWeaponName(hit, player);
  return GEAR.immune.weapons.some((prefix) => weapon.startsWith(prefix.toLowerCase()));
}

/** The item a monster needs worn to be harmed (GEAR.needsWorn), by its name. */
const needsWornByName = new Map((GEAR.needsWorn ?? []).flatMap((rule) => rule.names.map((name) => [name, rule])));
/** The item a monster needs in the attacker's inventory to be harmed (GEAR.needsCarried), by its name. */
const needsCarriedByName = new Map((GEAR.needsCarried ?? []).flatMap((rule) => rule.names.map((name) => [name, rule])));

function itemNames(container) {
  return (container?.getItems?.() ?? [])
    .filter((item) => item && item.getId() > 0)
    .map((item) => String(core.ItemDefinition.forId(item.getId())?.getName?.() ?? ""));
}

/** Whether the player has the item this monster can't be harmed without; true for one that needs none. */
function hasNeeded(player, name) {
  const worn = needsWornByName.get(name)?.worn;
  if (worn && !equippedNames(player).some((item) => worn.includes(item))) return false;
  const carried = needsCarriedByName.get(name)?.carried;
  return !carried || itemNames(player.getInventory?.()).some((item) => carried.includes(item));
}

/**
 * Zeroes a player's hit on a monster it can't harm. Run when the hit is queued (`dealtDamage`), before its combat XP
 * is paid on the damage it deals (Wiki: Combat), and again on landing for hits that skip the queue.
 */
function npcHit({ npc, hit }) {
  const attacker = hit?.getAttacker?.();
  if (!attacker?.isPlayer?.()) return;
  const player = attacker.getAsPlayer?.() ?? attacker;
  const name = npcName(npc);
  if (!hasNeeded(player, name) || (immuneNames.has(name) && !hurtsImmune(player, hit))) hit.setTotalDamage(0);
}

/** A player's hit as it is queued: a harpie bug swarm or kurask it can't harm takes 0, so it pays no combat XP. */
function dealtDamage({ target, hit }) {
  if (target?.isNpc?.()) npcHit({ npc: target, hit });
}

/**
 * `magic:thrall-attack`: no damage to a monster thralls can't hurt (Wiki, Thrall; Vyrewatch Sentinel; Vyrewatch), nor to
 * one only harmed with an item its owner lacks (Wiki, Crystal chime: "immune to all attacks").
 */
function thrallAttack(event) {
  const target = event?.target;
  const name = npcName(target);
  if (thrallImmuneNames.has(name) || thrallImmuneIds.has(target?.getId?.()) || !hasNeeded(event.player, name)) event.cancelled = true;
}

function attach(api) {
  api.onCombatHitRoll(hitRoll);
  api.registerIncomingDamageModifier(incomingDamage);
  api.onCombatHitResolved(hitResolved);
  api.onPlayerDealtDamage(dealtDamage);
  api.onNpcHitModify(npcHit);
  api.onCustomEvent("magic:thrall-attack", thrallAttack);
}

module.exports = { init, attach, hitRoll, hitResolved, incomingDamage, npcHit, dealtDamage, thrallAttack, protectedFrom, GEAR };
