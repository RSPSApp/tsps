"use strict";

/**
 * The Corporeal Beast: its stomp, regeneration, damage reduction and the damage overlay's count.
 * The attacks themselves are in Attacks.CorporealBeast.js; the dark energy core in DarkCore.*, which a
 * big hit here or an attack below 1,000 hitpoints can send out.
 *
 * Wiki ("Corporeal Beast/Strategies", Mechanics; the infobox):
 * - Every 7 ticks it checks for players under it and stomps them for 30-51, which no
 *   protection prayer stops.
 * - The same 7-tick timer: with nobody in the room it heals 75, then 10 more each time
 *   (75, 85, 95...); with 8 or more players in, it regenerates 5 per player.
 * - Drained stats come back once every 20 ticks.
 * - Melee and ranged deal half damage unless the weapon is Corpbane (spears, halberds,
 *   Osmumten's fang, the Thunder khopesh) on a stab style; magic is unaffected. King's barrage, a
 *   Leagues VI crossbow with no stab style, deals full damage on every style (Wiki: King's barrage).
 * - It respawns 50 ticks after dying.
 * Capture: the overlay's "Damage: N" is varbit 999 (script 693); its overhead health bar is
 * type 22, 160 wide (no boss health HUD is opened).
 * RuneLite (gameval): the stomp is CORP_DOUBLE_STOMP (1686), as Offline_Scape uses; Offline_Scape's
 * "You get trampled under the Beast's massive legs." is the stomp's message.
 */

const Shared = require("./Shared.CorporealBeast");
const Attacks = require("./Attacks.CorporealBeast");
const DarkCore = require("./DarkCore.CorporealBeast");
const { attackWeaponName, attackBonusType } = require("../../combat/effects/AttackWeapon");

const RESPAWN_TICKS = 50;
const SIZE = 5;
const TIMER = 7;
const STOMP = { anim: 1686, min: 30, max: 51 };
const REGEN = { first: 75, step: 10, crowd: 8, perPlayer: 5 };
const STAT_RESTORE_TICKS = 20;
const CORPBANE = /\bspear\b|warspear|sunspear|halberd|osmumten's fang|thunder khopesh/i;
const RANGED_CORPBANE = /^king's barrage$/i;
const STAB = 0;
const HEALTH_BAR = { id: 22, width: 160 };

/** Ticks without an attack on the Beast before an ironman fight's starter/invalidation resets (the
 * Wiki puts stat regeneration at three minutes without an attack; when "started" ends is ours). */
const FIGHT_RESET_TICKS = 300;

/** Each Beast's own state: its 7-tick timer, its empty-room heal and who has hurt it how much. */
function stateOf(npc) {
  if (!npc.__corp) {
    npc.__corp = { ticks: 0, regen: 0, damage: new Map(), core: null, starter: null, invalidated: false, lastAttack: 0 };
    npc.setStatRestoreTicks?.(STAT_RESTORE_TICKS);
    // Its hitpoints heal only by the scripted 7-tick heal below; the 20 ticks are for drained
    // stats alone (Wiki, Corporeal Beast/Strategies: "regenerates each drained stat once every
    // 20 ticks"), so the engine's hitpoint regen, which shares that interval, is off.
    npc.setFlag?.("combat:no-regen");
    npc.setHealthBar?.(HEALTH_BAR);
  }
  return npc.__corp;
}

function isCorp(npc) {
  return npc?.getId?.() === Shared.NPC.CORP;
}

/**
 * Ironman room kill credit (Wiki, Corporeal Beast/Strategies, Mechanics > Ironmen room):
 * "other players cannot assist in the encounter in any way: should someone damage or be attacked
 * by the boss after the fight has been started by another player, kill credit will be invalidated
 * for all players." The starter is the first player to damage the Beast in the ironman copy; the
 * normal room is unaffected. Invalidation clears the engine's damage record, and onBeforeDeath
 * clears it again at the killing hit, so NPCDeathTask settles no killer: no credit, loot or count.
 * The lobby brazier that lights blue while such a fight runs is not done: no Corp brazier loc
 * exists in the cache gamevals or the lobby's placed locs (docs/corporeal-beast.md).
 */
function invalidate(npc, state) {
  if (state.invalidated) return;
  state.invalidated = true;
  npc.getCombat?.()?.clearDamageMap?.();
}

function noteDamager(npc, attacker) {
  if (!Shared.isIronmanRoom(npc.getLocation())) return;
  const state = stateOf(npc);
  state.lastAttack = state.ticks;
  // By username, so a relogged starter is the same player (and no Player object is held on).
  const name = attacker.getUsername?.();
  if (!state.starter) state.starter = name;
  else if (state.starter !== name) invalidate(npc, state);
}

function noteBeastAttack(npc, player) {
  if (!Shared.isIronmanRoom(npc.getLocation())) return;
  const state = stateOf(npc);
  if (!state.starter) return;
  state.lastAttack = state.ticks;
  if (state.starter !== player.getUsername?.()) invalidate(npc, state);
}

function underneath(npc, player) {
  const at = npc.getLocation();
  const p = player.getLocation();
  return p.getX() >= at.getX() && p.getX() < at.getX() + SIZE && p.getY() >= at.getY() && p.getY() < at.getY() + SIZE;
}

function stomp(npc, players) {
  const { Animation, HitDamage, HitMask } = Shared.core();
  const victims = players.filter((player) => underneath(npc, player));
  if (victims.length === 0) return;
  npc.performAnimation(new Animation(STOMP.anim));
  for (const player of victims) {
    noteBeastAttack(npc, player);
    player.sendMessage("You get trampled under the Beast's massive legs.");
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(Shared.randomInclusive(STOMP.min, STOMP.max), HitMask.RED).markAttack()]);
  }
}

/** Nobody in the room: 75, then 10 more each time; a crowd of 8+ adds 5 a player. */
function regenerate(npc, state, players) {
  if (players.length === 0) {
    npc.heal(REGEN.first + state.regen * REGEN.step);
    state.regen++;
    state.damage.clear();
    return;
  }
  state.regen = 0;
  if (players.length >= REGEN.crowd) npc.heal(REGEN.perPlayer * players.length);
}

/** Three minutes without an attack ends the fight: starter/invalidation go and drained stats are
 * restored, whether or not anyone is in the room. The starter guard keeps the normal room (which
 * never sets lastAttack) from resetting mid-fight. */
function resetFightIfStale(npc, state) {
  if (!state.starter || state.ticks - state.lastAttack < FIGHT_RESET_TICKS) return;
  const { Skill } = Shared.core();
  state.starter = null;
  state.invalidated = false;
  state.lastAttack = 0;
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC]) {
    npc.setCurrentLevels(skill, npc.getMaxLevel(skill));
  }
  // Wiki (Strategies, Stat regeneration): "It will fully heal after three minutes if no one has attacked it."
  npc.heal(npc.getMaxHitpoints());
}

function tickBeast(npc) {
  if (npc.getHitpoints() <= 0 || !npc.isRegistered()) return;
  const state = stateOf(npc);
  resetFightIfStale(npc, state);
  if (++state.ticks % TIMER !== 0) return;
  const players = Shared.playersNear(npc);
  stomp(npc, players);
  regenerate(npc, state, players);
}

function tick() {
  Shared.core().World.getNpcs().forEach((npc) => {
    if (isCorp(npc)) tickBeast(npc);
  });
}

/** King's barrage is a Leagues VI (Demonic Pacts) item: its full damage is a Leagues VI character's only. */
function inLeagueSix(attacker) {
  const query = { player: attacker, league: null };
  Shared.api().emitCustomEvent("league:profile", query);
  return Number(query.league) === 6;
}

/** Half damage from melee and ranged, unless the hit was a Corpbane weapon's stab or a King's barrage shot. */
function halved(attacker, combatType, hit = null) {
  const { CombatType } = Shared.core();
  if (combatType === CombatType.MAGIC) return false;
  const name = attackWeaponName(hit, attacker);
  if (combatType === CombatType.RANGED) return !(RANGED_CORPBANE.test(name) && inLeagueSix(attacker));
  if (combatType !== CombatType.MELEE) return true;
  const stab = attackBonusType(hit, attacker) === STAB;
  return !(stab && CORPBANE.test(name));
}

/** A blow on the Beast: the reduction, then the overlay's count for the attacker. */
function onHit({ npc, hit }) {
  if (!isCorp(npc)) return;
  const attacker = hit.getAttacker?.();
  if (!attacker?.isPlayer?.()) return;
  noteDamager(npc, attacker);
  if (halved(attacker, hit.getCombatType(), hit)) {
    hit.multiplyRolls(0.5);
  }
  const damage = Math.min(hit.getTotalDamage(), npc.getHitpoints());
  const state = stateOf(npc);
  const total = (state.damage.get(attacker) ?? 0) + damage;
  state.damage.set(attacker, total);
  attacker.getPacketSender().sendVarbit(Shared.VARBIT.DAMAGE, total);
  DarkCore.beastHit(npc, hit.getTotalDamage());
}

/** The Beast's hit landing on a player (its melee and magic attacks; the stomp is in stomp()). */
function onPlayerHit({ player, hit }) {
  const attacker = hit.getAttacker?.();
  if (isCorp(attacker)) noteBeastAttack(attacker, player);
}

/** Death cleanup that must run whether or not a killer is settled: counts reset, the core goes. */
function resetAfterDeath(npc, state) {
  for (const player of state.damage.keys()) player.getPacketSender().sendVarbit(Shared.VARBIT.DAMAGE, 0);
  state.damage.clear();
  state.regen = 0;
  state.ticks = 0;
  state.starter = null;
  state.invalidated = false;
  state.lastAttack = 0;
  DarkCore.beastDied(npc);
}

/** It has died: everyone's count starts again. */
function onDeath({ npc }) {
  if (!isCorp(npc)) return;
  resetAfterDeath(npc, stateOf(npc));
}

/**
 * An invalidated ironman kill settles no killer (see invalidate), so onNpcDeath never fires for
 * it: clear the engine's damage record here, before NPCDeathTask reads it, and clean up here.
 */
function onBeforeDeath({ npc }) {
  if (!isCorp(npc) || !npc.__corp?.invalidated) return;
  const combat = npc.getCombat?.();
  combat?.clearDamageMap?.();
  resetAfterDeath(npc, stateOf(npc));
  // A thrall's damage is credited after this hook (ArceuusThralls' onApplied calls addDamage);
  // the death task settles next tick, so clear the record again just before it reads it.
  Shared.later("corporeal-beast:no-credit", 1, () => combat?.clearDamageMap?.());
}

function start() {
  Shared.core().NpcDefinition.forId(Shared.NPC.CORP).setRespawn(RESPAWN_TICKS);
  Shared.repeat("corporeal-beast", 1, () => tick());
}

module.exports = function registerCorporealBeast(api) {
  Shared.bind(api);
  api.registerNpcCombatMethodProvider([Shared.NPC.CORP], Attacks.method(), { singleton: false });
  api.onServerStartup(start);
  api.onNpcHitModify(onHit);
  api.onPlayerHitModify?.(onPlayerHit);
  api.onNpcBeforeDeath?.(onBeforeDeath);
  api.onNpcDeath(onDeath);
};

Object.assign(module.exports, {
  RESPAWN_TICKS, HEALTH_BAR, TIMER, STOMP, REGEN, STAT_RESTORE_TICKS,
  start, tickBeast, stomp, regenerate, halved, onHit, onPlayerHit, onDeath, onBeforeDeath, stateOf, noteDamager, noteBeastAttack,
});
