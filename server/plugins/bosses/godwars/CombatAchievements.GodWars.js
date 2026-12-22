"use strict";

/**
 * The generals' Combat Achievements (plugins/achievements/combatachievements/) that the fight itself
 * decides; the kill-count ones finish from the kill count. The rules are the cache's descriptions, with
 * the Wiki's page of each task for what they leave open.
 *
 * Each spawn of a general has a life, from when it appears to its death: whom it attacked, what its
 * chamber's player took and dealt. An emptied shared chamber heals its general, so the life starts over
 * (Dungeon.resetChamber). The shared fight tracker (Fights.CombatAchievements.js) can't judge these: it
 * starts at the first hit between a player and the general, so it misses a bodyguard's hit or an attack on
 * someone else before that, and it doesn't see recoil, Vengeance or thralls, which several of these forbid.
 *
 * When a task finishes:
 * - "Finish off ..." on the tick the killing hit lands, for whoever dealt it. Not recorded for a general; from
 *   other monsters' tasks with the same wording (227/00552 t13831, Not So Great After All; 227/00083 t21236,
 *   Sit Rat).
 * - "Kill ..." at the death, right after the kill count line, for the player with the kill. Recorded for nine of
 *   these tasks, in a league's private chambers: 227/910356, 910372, 910394, 910414, 910435, 910492 and 910525
 *   (docs/god-wars-dungeon.md has the ticks).
 * Both are judged on the killing hit: what lands on the player while the general falls doesn't count (Ours).
 *
 * A private chamber has one player and lasts one stay (Chambers.GodWars.js), so its kills are "without
 * leaving the room" for as long as it exists.
 */
const Common = require("./Common.GodWars");

// Set as this unit attaches: they need the server's classes, which the chamber's units are also loaded without.
let Gear;
let Demonbane;
let demonbaneWithoutBonus;

/** The thralls that fight in melee: lesser, superior and greater zombified (ArceuusSpells). */
const ZOMBIFIED_THRALLS = new Set([10884, 10885, 10886]);
/** The Wiki's Salamander weapon group. */
const SALAMANDER = /salamander$|^swamp lizard$/;

/** Whether the chamber's player was hurt in this life: by "general" or "bodyguard" or either, in one style or any. */
const hurt = (life, by = null, style = null) =>
  life.hurts.some((entry) => (by === null || entry.by === by) && (style === null || entry.style === style));

/** Task -> its rule, on the tick the killing hit lands ("Finish off ..."). */
const FINISHING_TASKS = {
  bandos: { "General Showdown": ({ life }) => life.bodyguardsDead },
  armadyl: { "Airborne Showdown": ({ life }) => life.bodyguardsDead },
  saradomin: { "Commander Showdown": ({ life }) => life.bodyguardsDead },
  zamorak: {
    "Demonic Showdown": ({ life }) => life.bodyguardsDead,
    "Demonbane Weaponry II": ({ life }) => life.finishedWithDemonbane,
  },
};

/** Task -> its rule, at the death ("Kill ..."). `dealt` is the killer's own damage in this life. */
const KILL_TASKS = {
  bandos: {
    "Ourg Freezer": ({ life }) => life.immobilised,
    "Ourg Freezer II": ({ life }) => !life.attacked,
  },
  armadyl: { "The Worst Ranged Weapon": ({ dealt }) => dealt.salamander },
  saradomin: {},
  zamorak: { "Yarr No More": ({ life }) => !life.usedSpecial },
};

/** The same, only in a private chamber. */
const PRIVATE_KILL_TASKS = {
  bandos: {
    "Defence Matters": ({ life }) => life.unhurtKills >= 2,
    "Keep Away": ({ life }) => !hurt(life),
    "Ourg Killer": ({ kills }) => kills >= 15,
  },
  armadyl: {
    "Collateral Damage": ({ life }) => !life.attackedDirectly && !life.targeted,
    "Swoop No More": ({ life }) => !hurt(life, null, "MELEE"),
    "Feather Hunter": ({ kills }) => kills >= 30,
  },
  saradomin: {
    Reminisce: ({ dealt }) => dealt.melee,
    "Moving Collateral": ({ life }) => !life.attackedDirectly,
    "Animal Whisperer": ({ life }) => !hurt(life),
    "Peach Conjurer": ({ kills }) => kills >= 50,
  },
  zamorak: {
    // A blocked or missed swing is no hit taken; his prayer smash always is (Wiki).
    "Demonic Defence": ({ life }) => !hurt(life, "general", "MELEE"),
    "The Bane of Demons": ({ dealt }) => dealt.demonbaneSpells,
    "Demon Whisperer": ({ life }) => !hurt(life, "bodyguard"),
    "Ash Collector": ({ kills }) => kills >= 20,
  },
};

/** General -> its life. */
const lives = new WeakMap();
/** Private chamber -> its kills, and those in a row up to the last without damage from the bodyguards. */
const stays = new WeakMap();
/** A player's splat on a general -> what dealt it, until it lands. */
const splats = new WeakMap();

const generalFaction = (npc) => Common.factions.find((faction) => faction.general === npc?.getId?.()) ?? null;
const isEcho = (npc) => npc.getAttribute?.("echo-boss:encounter");
const privateChamber = (npc) => npc?.__godwarsChamber?.area ?? null;
const hasGeneral = (npc) => npc?.isNpc?.() === true && generalFaction(npc) !== null && !isEcho(npc);

function lifeOf(npc) {
  if (!lives.has(npc)) {
    lives.set(npc, {
      // The general's attacks, and the player's on it.
      attacked: false, usedSpecial: false, attackedDirectly: false, targeted: false,
      // [{ by, style }] taken in a private chamber, each kind once; player name -> what their damage was made of,
      // and whether their thrall fights in melee. Names, so a general nobody kills holds no player who left.
      hurts: [], dealt: new Map(), meleeThralls: new Map(),
      // Settled by the killing hit.
      over: false, immobilised: false, bodyguardsDead: false, finishedWithDemonbane: false, unhurtKills: 0,
    });
  }
  return lives.get(npc);
}

function stayOf(area) {
  if (!stays.has(area)) stays.set(area, { kills: 0, unhurtKills: 0, hurtSinceKill: false });
  return stays.get(area);
}

/** The shared chamber was reset: its general's next fight is a new one. */
function forget(npc) {
  lives.delete(npc);
}

/** Every task whose rule the kill meets is the player's (one they have done is ignored). */
function finish(tasks, kill, player) {
  for (const [task, done] of Object.entries(tasks)) {
    if (done(kill)) Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
  }
}

// ------------------------------------------------------------------ what the generals do

/**
 * Graardor starts an attack on a player: Ourg Freezer II is over for everyone in the chamber, with the
 * recorded line (224/01461 t33), once a life.
 */
function graardorAttacks(npc, players) {
  if (isEcho(npc)) return;
  const life = lifeOf(npc);
  if (life.attacked) return;
  life.attacked = true;
  for (const player of players) {
    Common.api.emitCustomEvent("combat-achievements:failed", { player, task: "Ourg Freezer II", reason: "General Graardor attacked someone." });
  }
}

/** K'ril's prayer smash, on anyone and whether or not it hurts. */
function krilUsesSpecial(npc) {
  lifeOf(npc).usedSpecial = true;
}

/** Damage the player of a private chamber takes from the general or a bodyguard. */
function hurtInChamber({ attacker, target, hit }) {
  const area = attacker?.isNpc?.() ? privateChamber(attacker) : null;
  if (!area || target !== area.player || !(hit.getTotalDamage() > 0)) return;
  const by = attacker.getId() === area.faction.general ? "general" : "bodyguard";
  if (by === "bodyguard") Object.assign(stayOf(area), { unhurtKills: 0, hurtSinceKill: true });
  const general = area.entities.find((entity) => entity.isNpc?.() && entity.getId() === area.faction.general && entity.getHitpoints() > 0);
  if (!general) return;
  const life = lifeOf(general);
  const style = Common.core.CombatType[hit.getCombatType()];
  if (!hurt(life, by, style)) life.hurts.push({ by, style });
}

// ------------------------------------------------------------------ what the players do

function attackStarted({ attacker, target }) {
  if (attacker?.isPlayer?.() && hasGeneral(target)) lifeOf(target).attackedDirectly = true;
}

/** Each tick in a private chamber. Wiki, Collateral Damage: only targeting Kree'arra, before any attack, fails it. */
function noteTarget(player) {
  const target = player.getCombat().getTarget();
  if (hasGeneral(target) && target.getHitpoints() > 0) lifeOf(target).targeted = true;
}

/** Marks each splat of a player's hit on a general with what deals it, read as the attack is made. */
function hitQueued({ player, target, hit }) {
  // A cannonball, or a worn item's own damage (a dragonfire shield's), pays no ordinary XP: the weapon in hand didn't deal it.
  if (!hasGeneral(target) || !hit.rewardsExperience()) return;
  const { CombatType } = Common.core;
  const weapon = Gear.weaponName(player);
  const spell = hit.getSpell();
  const mark = {
    // The Voidwaker's special is a melee attack that deals magic damage, and fails (Wiki, Reminisce).
    melee: hit.getCombatType() === CombatType.MELEE && hit.getProtectionType() === CombatType.MELEE,
    demonbaneSpell: spell?.demonbane === true,
    // Blaze is a spell of the salamander's own; any other spell cast with one in hand is not the salamander's damage.
    salamander: SALAMANDER.test(weapon) && (!spell || spell.spellId() === player.getEquipment().get(Common.core.Equipment.WEAPON_SLOT).getId()),
    // Another spell cast with a demonbane weapon in hand is not that weapon's hit.
    demonbane: spell ? spell.demonbane === true : Demonbane.isDemonbaneAttack(player, null) || demonbaneWithoutBonus.has(weapon),
  };
  for (const splat of hit.getHits()) splats.set(splat, mark);
}

/** A player's thralls all hit alike, and a new one only attacks after the last one's hits have landed. */
function thrallAttacks({ player, thrall, target }) {
  if (hasGeneral(target)) lifeOf(target).meleeThralls.set(player.getUsername(), ZOMBIFIED_THRALLS.has(thrall.getId()));
}

/** Damage a general takes: whose, and whether it was all of one kind so far. The last of it is the killing hit. */
function damageLanded({ target, hit }) {
  if (!hasGeneral(target)) return;
  const life = lifeOf(target);
  if (life.over) return;
  // A burn's splat names nobody, but its damage was credited just before.
  const dealer = hit.getSource()?.isPlayer?.() ? hit.getSource().getAsPlayer() : target.getCombat().getLastDamager();
  const mark = splats.get(hit);
  if (dealer) {
    const name = dealer.getUsername();
    const dealt = life.dealt.get(name) ?? { melee: true, demonbaneSpells: true, salamander: true };
    // Without a mark it is no attack of the player's: recoil, Vengeance, a burn, a cannonball or a thrall's hit.
    dealt.melee &&= mark?.melee ?? (hit.getOrigin() === "thrall" && life.meleeThralls.get(name) === true);
    dealt.demonbaneSpells &&= mark?.demonbaneSpell ?? false;
    dealt.salamander &&= mark?.salamander ?? false;
    life.dealt.set(name, dealt);
  }
  if (target.getHitpoints() <= 0) killingHit(target, life, dealer, mark);
}

// ------------------------------------------------------------------ the kill

function bodyguardsDead(npc, faction) {
  const area = privateChamber(npc);
  const alive = (other) => faction.bodyguards.includes(other?.getId?.()) && other.getHitpoints() > 0;
  if (area) return !area.entities.some((entity) => entity.isNpc?.() && alive(entity));
  return ![...Common.core.World.getNpcs()].some((other) =>
    alive(other) && !other.getPrivateArea() && Common.factionForRoom(other.getLocation()) === faction);
}

/** The general's last hitpoints are gone: what the tasks are judged on is settled here. */
function killingHit(npc, life, dealer, mark) {
  const faction = generalFaction(npc);
  const area = privateChamber(npc);
  // A general spawned anywhere else has no bodyguards and no chamber.
  if (!area && Common.factionForRoom(npc.getLocation()) !== faction) return;
  life.over = true;
  // A freeze on the killing hit is on him by now, its damage after it: that kill counts (Wiki, Ourg Freezer).
  life.immobilised = npc.getTimers().has(Common.core.TimerKey.FREEZE);
  life.bodyguardsDead = bodyguardsDead(npc, faction);
  life.finishedWithDemonbane = mark?.demonbane === true;
  if (area) {
    const stay = stayOf(area);
    life.unhurtKills = hurt(life, "bodyguard") ? 0 : stay.unhurtKills + 1;
    stay.hurtSinceKill = false;
  }
  if (dealer) finish(FINISHING_TASKS[faction.key], { life }, dealer);
}

function generalDied({ npc, killer }) {
  if (!hasGeneral(npc)) return;
  const life = lives.get(npc);
  lives.delete(npc);
  if (!life?.over || !killer?.isPlayer?.()) return;
  const player = killer.getAsPlayer();
  const { key } = generalFaction(npc);
  const kill = { life, dealt: life.dealt.get(player.getUsername()) ?? {}, kills: 0 };
  finish(KILL_TASKS[key], kill, player);
  const area = privateChamber(npc);
  if (area?.player !== player) return;
  const stay = stayOf(area);
  kill.kills = ++stay.kills;
  // Ours: Defence Matters' two kills are "without taking any damage" for the wait between them too.
  stay.unhurtKills = stay.hurtSinceKill ? 0 : life.unhurtKills;
  finish(PRIVATE_KILL_TASKS[key], kill, player);
}

function attachCombatAchievements(api) {
  Gear = require("../../combat/effects/GearChecks.EquipmentEffects");
  Demonbane = require("../../combat/effects/Demonbane.EquipmentEffects");
  demonbaneWithoutBonus = require("../../achievements/combatachievements/tasks/GreaterDemons.CombatAchievements").DEMONBANE_WEAPONS_WITHOUT_DIRECT_BONUS;
  api.onPlayerDealtDamage(hitQueued);
  api.onCombatHitResolved(hurtInChamber);
  api.onCustomEvent("combat:attack-started", attackStarted);
  api.onCustomEvent("magic:thrall-attack", thrallAttacks);
  api.onCustomEvent("combat:damage-applied", damageLanded);
  api.onNpcDeath(generalDied);
}

module.exports = {
  attachCombatAchievements, graardorAttacks, krilUsesSpecial, noteTarget, forget,
  _test: { FINISHING_TASKS, KILL_TASKS, PRIVATE_KILL_TASKS },
};
