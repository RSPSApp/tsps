"use strict";

/**
 * The tombs' own consumables, usable only inside a raid.
 * Wiki: https://oldschool.runescape.wiki/w/Tombs_of_Amascut#Consumables gives every formula.
 * Captured: the messages (223/00014, 227/00553), and TOA_MIDRAIDLOOT_STATS_TIMER counting the salts
 * down from 32 in 25-tick steps (223/00014 ticks 1894-2669).
 * The silk dressing's and the scarab's lines, and how long both last: 227/00101 ticks 20907 to 20947, 21323 to 21423 and 21329 to 21369.
 * Our wording, no capture: the honey locust's line.
 */

const Shared = require("./Shared.TombsOfAmascut");
const Raid = require("./RaidState.TombsOfAmascut");
const { boostSkill, curePoisonAndVenom } = require("../../items/ConsumableEffects");

const CONSUME_ANIMATION = 829;
const ATTR_EFFECTS = "toa:supply-effects";

const SALTS_DURATION = 800;
const SALTS_REFRESH = 25;
/** Told as it wears off; the last of its nine restores comes four ticks before (227/00101 tick 21329: prayer up at 4, 8, 12 ... 36). */
const SCARAB_DURATION = 40;
const SCARAB_INTERVAL = 4;
const SCARAB_RESTORE = 8;
const SILK_DURATION = 100;
const SILK_INTERVAL = 5;
const SILK_HEAL = 5; // up to as much over the maximum (Wiki)
const ADRENALINE_DURATION = 250;
const ADRENALINE_OVER = "<col=ff3045>The energy cost of your special attacks has returned to normal.</col>";
const HONEY_LOCUST_HEAL = 20;
const SALTS_RUN_ENERGY = 25;
/** Wiki (Ambrosia): acts as a dose of antidote++ — 12 minutes of poison immunity, the first 18-36 seconds of it venom immunity.
 * 36 is the maximum: the dose joins the running poison pulse, so the first step can be short (rsprox 3280: venom
 * resistance ended 33 ticks after the drink; 1003237 on a fresh pulse). */
const AMBROSIA_IMMUNITY_SECONDS = 720;

function skills() {
  const { Skill } = Shared.core();
  return {
    combat: [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC],
    all: Skill.values().filter((skill) => skill !== Skill.HITPOINTS && skill !== Skill.PRAYER),
    Skill,
  };
}

function effectsOf(player) {
  let effects = player.getAttribute(ATTR_EFFECTS);
  if (!effects) {
    effects = { salts: 0, scarab: 0, silk: 0, adrenaline: 0, fresh: new Set() };
    player.setAttribute(ATTR_EFFECTS, effects);
  }
  return effects;
}

/** Starts a lasting effect: its `ticks` count from the tick after the click (salts 775 and 800, scarab 40, dressing 100 ticks on). */
function start(player, effect, ticks) {
  const effects = effectsOf(player);
  effects[effect] = ticks;
  effects.fresh.add(effect);
}

/** One tick of a lasting effect: whether it is on and one has passed. The click's own tick comes round here too and isn't one. */
function counts(effects, effect) {
  if (effects[effect] <= 0 || effects.fresh.delete(effect)) return false;
  effects[effect]--;
  return true;
}

/** Added to the current level up to base + boost (the shared potion rule). */
function boost(player, skill, percent, flat) {
  boostSkill(player, skill, flat, percent);
}

function restore(player, skill, percent, flat) {
  const manager = player.getSkillManager();
  const max = manager.getMaxLevel(skill);
  const current = manager.getCurrentLevel(skill);
  if (current < max) manager.setCurrentLevels(skill, Math.min(max, current + Math.floor(max * percent) + flat));
}

function heal(player, amount, overheal) {
  const { Skill } = Shared.core();
  const max = player.getSkillManager().getMaxLevel(Skill.HITPOINTS);
  const current = player.getHitpoints();
  const cap = max + overheal;
  if (current < cap) player.setHitpoints(Math.min(cap, current + amount));
}

/** Nectar: heals 15% + 3 past full, at the cost of a twentieth of each combat stat as it stands, + 5. */
function nectar(player) {
  const { combat, Skill } = skills();
  const manager = player.getSkillManager();
  const amount = Math.floor(manager.getMaxLevel(Skill.HITPOINTS) * 0.15) + 3;
  heal(player, amount, amount);
  for (const skill of combat) manager.decreaseCurrentLevel(skill, Math.floor(manager.getCurrentLevel(skill) / 20 + 5), 0);
  Shared.filteredLine(player, "You drink some of the nectar. It hurts! This was not made for mortals.");
}

/**
 * Tears: restores stats and prayer, and those of party members within the 3x3 too (Wiki), who read
 * "<name> has restored your prayer and combat stats." (227/01852).
 */
function tears(player) {
  const { all, Skill } = skills();
  for (const skill of all) restore(player, skill, 0.25, 3);
  const prayerMax = player.getSkillManager().getMaxLevel(Skill.PRAYER);
  restoreAbove(player, Skill.PRAYER, Math.floor(prayerMax / 4) + 10);
  player.sendMessage("You drink some of the tears.");
  const raid = Raid.raidOf(player);
  for (const other of raid?.players ?? []) {
    if (other === player || raid.member(other).ghost || other.getLocation().getDistance(player.getLocation()) > 1) continue;
    for (const skill of all) restore(other, skill, 0.25, 3);
    const otherMax = other.getSkillManager().getMaxLevel(Skill.PRAYER);
    restoreAbove(other, Skill.PRAYER, Math.floor(otherMax / 10) + 10);
    other.sendMessage(`${Shared.displayName(player)} has restored your prayer and combat stats.`);
  }
}

function restoreAbove(player, skill, amount) {
  const manager = player.getSkillManager();
  const max = manager.getMaxLevel(skill);
  manager.setCurrentLevels(skill, Math.min(max, manager.getCurrentLevel(skill) + amount));
}

/** Ambrosia: everything restored, hitpoints and prayer over their maximum. */
function ambrosia(player) {
  const { all, Skill } = skills();
  const manager = player.getSkillManager();
  for (const skill of all) restore(player, skill, 1, 0);
  const hp = manager.getMaxLevel(Skill.HITPOINTS);
  player.setHitpoints(hp + Math.floor(hp * 0.25) + 2);
  const prayer = manager.getMaxLevel(Skill.PRAYER);
  manager.setCurrentLevels(Skill.PRAYER, Math.max(manager.getCurrentLevel(Skill.PRAYER), prayer) + Math.floor(prayer * 0.2) + 5);
  player.setRunEnergy(100);
  player.getPacketSender().sendRunEnergy?.();
  curePoisonAndVenom(player);
  const immunity = player.getCombat().getPoisonImmunityTimer();
  if (immunity.secondsRemaining() < AMBROSIA_IMMUNITY_SECONDS) immunity.start(AMBROSIA_IMMUNITY_SECONDS);
  player.sendMessage("You drink the ambrosia. You feel reinvigorated.");
}

function applySalts(player) {
  for (const skill of skills().combat) boost(player, skill, 0.16, 11);
}

function salts(player) {
  start(player, "salts", SALTS_DURATION);
  applySalts(player);
  player.setRunEnergy(Math.min(100, player.getRunEnergy() + SALTS_RUN_ENERGY));
  player.getPacketSender().sendRunEnergy?.();
  sendSaltsTimer(player);
  player.sendMessage("You crush the salts. Your heart rate increases.");
}

function sendSaltsTimer(player) {
  const left = effectsOf(player).salts;
  player.getPacketSender().sendVarbit(Shared.VARBIT.SALTS_TIMER, Math.ceil(left / SALTS_REFRESH));
}

function scarab(player) {
  start(player, "scarab", SCARAB_DURATION);
  player.sendMessage("You crack the crystal in your hand.");
}

function adrenaline(player) {
  start(player, "adrenaline", ADRENALINE_DURATION);
  player.getPacketSender().sendVarbit(Shared.VARBIT.ADRENALINE_ACTIVE, 1);
  player.sendMessage("You drink some of the potion, reducing the energy cost of your special attacks.");
}

/** Whether liquid adrenaline is halving this player's specials (Raid's combat-special:cost). */
function hasAdrenaline(player) {
  return (player.getAttribute(ATTR_EFFECTS)?.adrenaline ?? 0) > 0;
}

function silkDressing(player) {
  start(player, "silk", SILK_DURATION);
  player.sendMessage("You quickly apply the dressing to your wounds.");
}

/** Wiki: heals 20 past full, and restores a quarter of the Prayer level + 7. */
function honeyLocust(player) {
  const { Skill } = Shared.core();
  heal(player, HONEY_LOCUST_HEAL, HONEY_LOCUST_HEAL);
  restoreAbove(player, Skill.PRAYER, Math.floor(player.getSkillManager().getMaxLevel(Skill.PRAYER) / 4) + 7);
  Shared.filteredLine(player, "It heals some health.");
}

/** item name -> { effect, chain (most doses first), food } */
function definitions() {
  const I = Shared.core().ItemIdentifiers;
  return {
    Nectar: { effect: nectar, chain: [I.NECTAR_4_, I.NECTAR_3_, I.NECTAR_2_, I.NECTAR_1_] },
    "Tears of elidinis": { effect: tears, chain: [I.TEARS_OF_ELIDINIS_4_, I.TEARS_OF_ELIDINIS_3_, I.TEARS_OF_ELIDINIS_2_, I.TEARS_OF_ELIDINIS_1_] },
    Ambrosia: { effect: ambrosia, chain: [I.AMBROSIA_2_, I.AMBROSIA_1_] },
    "Smelling salts": { effect: salts, chain: [I.SMELLING_SALTS_2_, I.SMELLING_SALTS_1_] },
    "Blessed crystal scarab": { effect: scarab, chain: [I.BLESSED_CRYSTAL_SCARAB_2_, I.BLESSED_CRYSTAL_SCARAB_1_] },
    "Liquid adrenaline": { effect: adrenaline, chain: [I.LIQUID_ADRENALINE_2_, I.LIQUID_ADRENALINE_1_] },
    "Silk dressing": { effect: silkDressing, chain: [I.SILK_DRESSING_2_, I.SILK_DRESSING_1_], food: true },
    "Honey locust": { effect: honeyLocust, chain: [I.HONEY_LOCUST], food: true },
  };
}

let supplyByItem = null;

function supplyFor(itemId) {
  if (!supplyByItem) {
    supplyByItem = new Map();
    for (const definition of Object.values(definitions())) {
      definition.chain.forEach((id, index) => supplyByItem.set(id, { ...definition, next: definition.chain[index + 1] ?? -1 }));
    }
  }
  return supplyByItem.get(itemId) ?? null;
}

function consume(event) {
  const { player, itemId, slot } = event;
  const supply = supplyFor(itemId);
  if (!supply) return false;
  const raid = Raid.raidOf(player);
  if (!raid || !Shared.inTombs(player.getLocation())) {
    player.sendMessage("You can only use this within the Tombs of Amascut.");
    return true;
  }
  const api = Shared.api();
  const allowed = supply.food ? api.emitCanEat(player, itemId) : api.emitCanDrink(player, itemId);
  if (allowed === false) return true;
  const { TimerKey, Animation, Item } = Shared.core();
  const timer = supply.food ? TimerKey.FOOD : TimerKey.POTION;
  if (player.getTimers().has(timer)) return true;
  player.getTimers().registers(timer, 3);
  player.getInventory().deleteAtSlot(slot, 1, false);
  if (supply.next !== -1) player.getInventory().setItem(slot, new Item(supply.next, 1));
  player.getInventory().refreshItems();
  player.performAnimation(new Animation(CONSUME_ANIMATION));
  supply.effect(player);
  // 223/00014: "You have 3 doses left." after each, and after the last one that it was (rsprox 1852 tick 28743; 34 in seven recordings).
  const left = supply.next === -1 ? 0 : supply.chain.length - supply.chain.indexOf(supply.next);
  if (left > 0) Shared.filteredLine(player, `You have ${left} dose${left === 1 ? "" : "s"} left.`);
  else if (supply.chain.length > 1) Shared.filteredLine(player, "You have used the last of it.");
  return true;
}

/** Ticks the lasting effects: salts re-boost, scarab and silk restore, adrenaline refunds. */
function tickEffects({ player }) {
  const effects = player.getAttribute(ATTR_EFFECTS);
  if (!effects) return;
  const { Skill } = Shared.core();
  if (counts(effects, "salts")) {
    if (effects.salts === SALTS_REFRESH) player.sendMessage("<col=ef1020>Your smelling salts effect has almost run out!");
    if (effects.salts === 0) {
      for (const skill of skills().combat) {
        player.getSkillManager().setCurrentLevels(skill, player.getSkillManager().getMaxLevel(skill));
      }
      player.sendMessage("<col=ff3045>The boost from the smelling salts has worn off!</col>");
      player.getPacketSender().sendVarbit(Shared.VARBIT.SALTS_TIMER, 0);
    } else if (effects.salts % SALTS_REFRESH === 0) {
      applySalts(player);
      sendSaltsTimer(player);
    }
  }
  if (counts(effects, "scarab")) {
    if (effects.scarab === 0) player.sendMessage("<col=ff3045>The restoring effect of the crystal has worn off!</col>");
    else if (effects.scarab % SCARAB_INTERVAL === 0) restore(player, Skill.PRAYER, 0, SCARAB_RESTORE);
  }
  if (counts(effects, "silk")) {
    if (effects.silk % SILK_INTERVAL === 0) heal(player, SILK_HEAL, SILK_HEAL);
    if (effects.silk === 0) player.sendMessage("<col=ff3045>The healing effect of your dressing has worn off!</col>");
  }
  if (counts(effects, "adrenaline")) {
    if (effects.adrenaline === 0) {
      player.sendMessage(ADRENALINE_OVER);
      player.getPacketSender().sendVarbit(Shared.VARBIT.ADRENALINE_ACTIVE, 0);
    }
  }
  if (!effects.salts && !effects.scarab && !effects.silk && !effects.adrenaline) player.setAttribute(ATTR_EFFECTS, null);
}

/**
 * A death ends the smelling salts, without a word (227/01753 tick 5082, 227/01759 tick 2664, 227/01762 ticks 18798 and 19948). The
 * adrenaline goes on (235/03431: dead at tick 1307, over as they leave at 1313), and here the scarab and the dressing do.
 */
function died(player) {
  const effects = player.getAttribute(ATTR_EFFECTS);
  if (!effects || effects.salts <= 0) return;
  effects.salts = 0;
  effects.fresh.delete("salts");
  sendSaltsTimer(player);
}

/** Leaving the tombs ends every supply effect; of the adrenaline the player is told (234/03280 tick 6868, 235/03431 tick 1313). */
function clearEffects({ player }) {
  if (!player.getAttribute(ATTR_EFFECTS)) return;
  const effects = effectsOf(player);
  if (effects.salts > 0) {
    for (const skill of skills().combat) player.getSkillManager().setCurrentLevels(skill, player.getSkillManager().getMaxLevel(skill));
  }
  if (effects.adrenaline > 0) player.sendMessage(ADRENALINE_OVER);
  player.getPacketSender().sendVarbit(Shared.VARBIT.SALTS_TIMER, 0);
  player.getPacketSender().sendVarbit(Shared.VARBIT.ADRENALINE_ACTIVE, 0);
  player.setAttribute(ATTR_EFFECTS, null);
}

/** A supply's doses and its family (most doses first), or null for anything else. */
function doses(itemId) {
  const supply = supplyFor(itemId);
  if (!supply) return null;
  return { chain: supply.chain, doses: supply.chain.length - supply.chain.indexOf(itemId) };
}

module.exports = function registerTombsSupplies(api) {
  Shared.bind(api);
  api.onItemFirstAction(consume);
  Raid.onRaidArea("process", tickEffects);
  Raid.onRaidArea("leave", clearEffects);
};
module.exports.doses = doses;
module.exports.hasAdrenaline = hasAdrenaline;
module.exports.died = died;
