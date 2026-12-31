"use strict";

/**
 * The generals' and bodyguards' attacks, built from captured specs (rsprox): the NPC's sequence
 * and spot animation, the sound, the projectile with its launch cycle, arc and height, and how its
 * flight time grows per tile. The hit lands on the first tick (30 cycles) at or after the projectile,
 * a melee hit on the attack's own tick.
 *
 *   { style: "MELEE" | "RANGED" | "MAGIC", anim, sound?, maxHit?, minHit?, npcGfx?: [id, height],
 *     projectile?: { id, start, base, perTile, angle, progress, startHeight, endHeight },
 *     targetGfx?: { id, delay?: number | "impact", height? }, room?: true, accuracyAs?: style,
 *     alwaysHits?: true }
 *
 * `maxHit` defaults to the NPC's own; `room` hits every player in the chamber; `alwaysHits` skips
 * the accuracy roll (K'ril's prayer smash always lands 35-49, Wiki).
 */
const Common = require("./Common.GodWars");

const ROOM_SCAN_DISTANCE = 16;

function flightCycles(projectile, distance) {
  const end = projectile.base + projectile.perTile * distance;
  // A captured base below the launch (Growler, Balfrug) lands at or before it up close, which
  // the client drops: fly 5 + 10 a tile from the launch there instead (#1862).
  return end > projectile.start + 1 ? end : projectile.start + 5 + 10 * distance;
}

function distanceBetween(npc, target) {
  const { Projectile } = Common.core;
  return Projectile.centreOf(npc).getDistance(Projectile.centreOf(target));
}

/** Players in the NPC's chamber: its instance, or the shared chamber's box. */
function chamberPlayers(npc) {
  const chamber = npc.__godwarsChamber;
  if (chamber) return chamber.area.getPlayers().filter((player) => player.getHitpoints() > 0);
  const faction = Common.factionForRoom(npc.getLocation());
  if (!faction) return [];
  return npc.getPlayersWithinDistance(ROOM_SCAN_DISTANCE).filter((player) => {
    const at = player.getLocation();
    return player.getHitpoints() > 0 && Common.inBox(faction.room, at.getX(), at.getY(), at.getZ());
  });
}

function sendProjectile(npc, target, projectile) {
  const { Projectile } = Common.core;
  const end = flightCycles(projectile, distanceBetween(npc, target));
  Projectile.createProjectile(npc, target, projectile.id, projectile.start, end, projectile.startHeight, projectile.endHeight)
    .withAngle(projectile.angle)
    .withProgress(projectile.progress)
    .sendProjectile();
  return end;
}

/**
 * Footprint-to-footprint distance between two mobiles (1 is beside each other), for picks that
 * turn on melee range. Sizes fall back to 1 where a mock omits them.
 */
function footprintDistance(a, b) {
  const at = a.getLocation(), to = b.getLocation();
  const sizeA = a.getSize?.() ?? 1, sizeB = b.getSize?.() ?? 1;
  const dx = Math.max(0, at.getX() - (to.getX() + sizeB - 1), to.getX() - (at.getX() + sizeA - 1));
  const dy = Math.max(0, at.getY() - (to.getY() + sizeB - 1), to.getY() - (at.getY() + sizeA - 1));
  return Math.max(dx, dy);
}

/**
 * A combat method that plays `choose(npc, target)`'s attack. `reach` is how far the NPC attacks
 * from (melee only: 1); `onAttack(npc, attack)` runs as an attack starts. `reachFor(attack)` makes
 * the reach follow the attack about to be used: the pick is made (and kept) the first time the
 * reach is asked with a target in hand, so a melee pick walks the NPC in instead of swinging from
 * `reach` tiles away, while an attack picked that reaches further is used from there. The pick is
 * spent by `start` and dropped when the combat ends.
 */
function createMethod({ choose, reach = 1, reachFor = null, onHit = null, onAttack = null }) {
  const { CombatMethod, CombatType, CombatFactory, PendingHit, Animation } = Common.core;
  return class GodWarsCombatMethod extends CombatMethod {
    constructor() {
      super();
      this.attack = null;
      this.pending = null;
      this.landing = new Map();
    }

    type() {
      return CombatType[(this.attack ?? this.pending)?.style ?? "MELEE"];
    }

    attackDistance(npc) {
      if (!reachFor) return reach;
      if (!this.pending) {
        const target = npc?.getCombat?.()?.getTarget?.();
        if (!target) return reach;
        this.pending = choose(npc, target);
      }
      return reachFor(this.pending);
    }

    aggressionReach() {
      return reach;
    }

    onCombatEnded() {
      this.pending = null;
    }

    accuracyDefenceType(type) {
      return this.attack?.accuracyAs ? CombatType[this.attack.accuracyAs] : type;
    }

    start(npc, target) {
      const attack = this.pending ?? choose(npc, target);
      this.pending = null;
      this.attack = attack;
      this.landing.clear();
      if (!attack) return;
      onAttack?.(npc, attack);
      npc.performAnimation(new Animation(attack.anim));
      if (attack.npcGfx) npc.performGraphic(Common.graphic(attack.npcGfx[0], { height: attack.npcGfx[1] ?? 0 }));
      if (attack.sound) Common.areaSound(npc, attack.sound);
      if (attack.say) npc.forceChat(attack.say);
      for (const victim of this.victims(npc, target)) {
        const end = attack.projectile ? sendProjectile(npc, victim, attack.projectile) : 0;
        this.landing.set(victim, end);
        if (attack.targetGfx) {
          const delay = attack.targetGfx.delay === "impact" ? end : attack.targetGfx.delay ?? 0;
          victim.performGraphic(Common.graphic(attack.targetGfx.id, { delay, height: attack.targetGfx.height ?? 0 }));
        }
      }
    }

    victims(npc, target) {
      if (!this.attack?.room) return [target];
      const players = chamberPlayers(npc);
      return players.includes(target) ? players : [target, ...players];
    }

    hits(npc, target) {
      const attack = this.attack;
      if (!attack) return [];
      const maxHit = attack.maxHit ?? npc.getDefinition().getMaxHit();
      const hits = [];
      for (const [victim, end] of this.landing) {
        // A hit N ticks out splats 30N cycles after the send: the first tick at or after landing (#1862).
        const delay = attack.hitDelay ?? (attack.projectile ? Common.core.Projectile.ticksToLand(end) : 0);
        const hit = new PendingHit(npc, victim, this, attack.alwaysHits ? { delay, rollAccuracy: false } : delay);
        CombatFactory.applyStyleDamage(hit, maxHit, { minHit: attack.minHit ?? 0, bypassProtectionPrayer: attack.throughPrayer === true });
        hits.push(hit);
      }
      return hits;
    }

    handleAfterHitEffects(hit) {
      onHit?.(this.attack, hit);
    }
  };
}

/** One attack, always the same: a bodyguard. */
function single(attack, reach) {
  return createMethod({ choose: () => attack, reach });
}

/** Keeps a scripted arena's NPC on its target however far it moves from its spawn. */
const NO_RETREAT_FLAG = "combat:no-retreat";

/**
 * A general's hitpoint and stat regen interval where it is measured, by faction (Wiki,
 * User:Orion/Regen: General Graardor 10/10, Commander Zilyana 10/10); Kree'arra and K'ril are not
 * listed there and keep the NPC default of 100 ticks.
 */
const GENERAL_STAT_RESTORE_TICKS = { bandos: 10, saradomin: 10 };

/**
 * The general and bodyguards attack whoever is in their chamber on sight (Wiki); ordinary
 * aggression only reaches a few tiles from their spawns. `npcs` are the chamber's candidates.
 *
 * A chamber is a scripted public arena rather than open-world hunting, so the boss and its
 * bodyguards are claimed by the arena as soon as it engages them: `combat:no-retreat` stops the
 * ordinary aggression leash cutting the fight short when a player crosses the room, exactly as
 * the private chamber's own area does. The chamber's existing rules still end the fight - it
 * resets the general and bodyguards when the room empties (`Dungeon.resetChamber`) and the
 * private instance owns its copies. Followers are deliberately not flagged: the dungeon's
 * `npcAggression` rule makes them attack on sight, but they keep their normal leash. A general with
 * a measured regen interval gets it here too, every tick a player is in its chamber.
 */
function engage(player, faction, npcs) {
  const { CombatFactory } = Common.core;
  for (const npc of npcs) {
    if (!npc || npc.getHitpoints() <= 0 || npc.getPrivateArea() !== player.getPrivateArea()) continue;
    if (npc.getId() !== faction.general && !faction.bodyguards.includes(npc.getId())) continue;
    if (!npc.hasFlag(NO_RETREAT_FLAG)) npc.setFlag(NO_RETREAT_FLAG);
    const restoreTicks = npc.getId() === faction.general ? GENERAL_STAT_RESTORE_TICKS[faction.key] : undefined;
    if (restoreTicks) npc.setStatRestoreTicks?.(restoreTicks);
    if (CombatFactory.inCombat(npc) || npc.getCombat().getTarget()) continue;
    npc.getCombat().attack(player);
  }
}

/** The weapons that reach a flying monster in melee: halberds and salamanders, of which the swamp lizard is one (Wiki). */
const REACHES_FLYERS = /halberd|salamander|swamp lizard/;

/**
 * Kree'arra, his bodyguards and the aviansies fly (`flying` in the data): only a halberd or salamander reaches them in
 * melee, also with a special that deals magic damage, as the Voidwaker's (Wiki, Kree'arra), and the eldritch nightmare
 * staff's without an autocast spell (`reachesFlyers`, the special's own answer). Armadyl's spiritual warriors,
 * rangers and mages don't fly, and "can now be hit with all melee attacks" (Wiki, each page's changes, 25 June 2025).
 * The refused try still angers it: it "will become aggressive and start attacking the player if it hasn't already" (Wiki,
 * Aviansie), also one that leaves a wearer of Armadyl's items alone and one "in combat with another monster" (the same
 * page). Ours: one that is fighting another player goes on with them.
 */
function deniesMelee(attacker, target, method) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
  const id = target.getId();
  const faction = Common.factionForNpc(id);
  if (!faction?.flying?.some(([lo, hi]) => id >= lo && id <= hi)) return null;
  if (method?.type?.() !== Common.core.CombatType.MELEE && method?.reachesFlyers?.(attacker) !== false) return null;
  const { Equipment, ItemDefinition } = Common.core;
  const weapon = attacker.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
  const name = weapon > 0 ? ItemDefinition.forId(weapon)?.getName?.()?.toLowerCase?.() ?? "" : "";
  if (REACHES_FLYERS.test(name)) return null;
  // "The Aviansie is flying ..." (rsprox 227/910288). One with a name of its own has no "The", as Dawn (rsprox 1863 t11392).
  const named = id === faction.general || faction.bodyguards.includes(id);
  attacker.sendMessage(`${named ? "" : "The "}${target.getCurrentDefinition().getName()} is flying too high for you to attack using melee.`);
  const combat = target.getCombat();
  const heldByAnother = [combat.getTarget(), combat.getAttacker()].some((foe) => foe?.isPlayer() && foe !== attacker);
  if (!heldByAnother && combat.getTarget() !== attacker) combat.attack(attacker);
  return false;
}

module.exports = { createMethod, single, engage, deniesMelee, chamberPlayers, footprintDistance };
