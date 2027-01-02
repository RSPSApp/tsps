"use strict";

/**
 * Kree'arra and his flock, as captured (rsprox). Kree'arra's one attack animation throws either
 * a ranged tornado or a magic blast (equally often in the captures) at every player in the
 * chamber; the magic one rolls against Ranged defence (Wiki). Melee only reaches them with a
 * halberd or salamander (Combat.GodWars deniesMelee).
 *
 * Wiki (Kree'arra, Fight overview): "if no one is targeting Kree'arra, he will fly up to players
 * to use Melee attacks as well" — the claw swipe (cache seq godwars_armadyl_avatar_claw_attack
 * 6981; recorded beside the player at local 1000337 t4544 and local 1000492 t1263, each with its
 * hit on the same tick and sound 3892; max hit 25 from the Wiki infobox). His wind attacks "can
 * knock the player back a tile unless they are standing in the corners" (Wiki,
 * Kree'arra/Strategies): the knock shows the stunned animation (848), spotanim (80) and area
 * sound 2727 on the attack tick, independent of the damage dealt. Spotanim 80 counts 140/313
 * wind attacks in rsprox-801, 225/743 in local 1000337, 492/1223 in local 1000339 and 197/462
 * in local 1000492 (1054/2741, about 38%) — so each wind attack rolls 2 in 5 per victim as it
 * starts. Ours tries north/south away from him first, then east/west (the captured order in
 * local 1000492); in a corner the visuals and sound still play and only the move is left out.
 */
const Common = require("./Common.GodWars");
const Combat = require("./Combat.GodWars");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const REACH = 8;
const WIND = { start: 51, base: 60, perTile: 8, angle: 15, progress: 64, startHeight: 172, endHeight: 124 };

const TORNADO = { style: "RANGED", anim: 6980, sound: 3870, projectile: { id: 1199, ...WIND }, room: true, maxHit: 69 };
const BLAST = { style: "MAGIC", anim: 6980, sound: 3870, projectile: { id: 1200, ...WIND }, room: true, maxHit: 21, accuracyAs: "RANGED" };
const CLAW = { style: "MELEE", anim: 6981, sound: 3892, maxHit: 25, accuracyAs: "MAGIC" };

/** canMoveIsBlocked's directions for a straight step. */
const STEP_DIRECTION = { "0,1": 1, "-1,0": 3, "1,0": 4, "0,-1": 6 };
const KNOCKBACK_ANIM = 848;
const KNOCKBACK_GFX = 80;
const KNOCKBACK_SOUND = 2727;

/** Whether anyone in the chamber is attacking Kree'arra (Wiki: until then he uses melee). */
function targetedByAnyone(npc, target) {
  if (target?.getCombat?.()?.getTarget?.() === npc) return true;
  return Combat.chamberPlayers(npc).some((player) => player.getCombat?.()?.getTarget?.() === npc);
}

/** A pick stands only while its targeting condition still holds (see Combat.GodWars stillValid). */
function clawStillValid(attack, npc, target) {
  return attack.style === "MELEE" ? !targetedByAnyone(npc, target) : targetedByAnyone(npc, target);
}

/**
 * Knocks its player a tile away from Kree'arra, with the captured stunned animation,
 * spotanim and area sound — played even in a corner, where only the move is left out.
 * `RegionManager.canMoveIsBlocked` answers TRUE when the step can be taken (despite its
 * name; Reachable.Bosses and Obor use it that way), so a free step is the negated answer.
 *
 * The slide's landing `moveTo`s the player, which leaves them needing placement for a
 * tick, and combat then lets go of their target. Live keeps the player's attack going
 * through a knock, so the run remembers who they were attacking and, on the tick after
 * the landing, attacks them again — unless they have since attacked something else (a
 * live target), moved off the landing tile, died or the target is gone. A cornered
 * player is not placed, so their attack is untouched and needs no restoring.
 */
function knockback(npc, player) {
  if (!player?.isPlayer?.()) return;
  const { RegionManager } = Common.core;
  const at = npc.getLocation(), size = npc.getSize?.() ?? 1;
  const to = player.getLocation();
  const cx = at.getX() + (size - 1) / 2, cy = at.getY() + (size - 1) / 2;
  const awayX = Math.sign(to.getX() - cx) || 1, awayY = Math.sign(to.getY() - cy) || 1;
  // North/south first, then east/west: the captured order (local 1000492, where a player
  // mostly west of him is still pushed north when that tile is open).
  const tries = [[0, awayY], [awayX, 0]];
  let dest = null;
  for (const [dx, dy] of tries) {
    if (!RegionManager.canMoveIsBlocked(to, STEP_DIRECTION[`${dx},${dy}`], player.getPrivateArea?.())) continue;
    dest = [to.getX() + dx, to.getY() + dy];
    break;
  }
  const wasAttacking = player.getCombat?.()?.getTarget?.() ?? null;
  player.performGraphic(Common.graphic(KNOCKBACK_GFX, { height: 124 }));
  Common.core.Sounds?.playAreaSound?.({
    soundId: KNOCKBACK_SOUND, x: to.getX(), y: to.getY(), level: to.getZ(), radius: 10, source: player,
  });
  if (!dest || (player.getAttribute && ObstacleRunner.isBusy(player))) {
    player.performAnimation(new Common.core.Animation(KNOCKBACK_ANIM));
    return;
  }
  ObstacleRunner.run({ player }, [
    { move: dest, anim: KNOCKBACK_ANIM, speed: [0, 20], ticks: 1 },
  ], {
    onFinish: (completed) => {
      if (!completed || !wasAttacking) return;
      Common.later(1, () => {
        if (!player.isRegistered?.() || player.getHitpoints?.() <= 0) return;
        if (!wasAttacking.isRegistered?.() || wasAttacking.getHitpoints?.() <= 0) return;
        const landed = player.getLocation();
        if (landed.getX() !== dest[0] || landed.getY() !== dest[1]) return;
        if (player.getCombat?.()?.getTarget?.()) return;
        player.getCombat().attack(wasAttacking);
      });
    },
  });
}

const SKREE = {
  style: "MAGIC",
  anim: 6955,
  sound: 3851,
  npcGfx: [1194, 0],
  projectile: { id: 1201, start: 31, base: 46, perTile: 10, angle: 16, progress: 64, startHeight: 400, endHeight: 124 },
  targetGfx: { id: 1195, delay: "impact" },
};
const GEERIN = {
  style: "RANGED",
  anim: 6956,
  sound: 2699,
  projectile: { id: 1192, start: 41, base: 46, perTile: 5, angle: 15, progress: 11, startHeight: 250, endHeight: 146 },
};
const KILISA = { style: "MELEE", anim: 6957 };

function chooseKreeArra(npc, target) {
  if (!targetedByAnyone(npc, target)) return CLAW;
  return Common.core.Misc.randomInclusive(0, 1) === 0 ? TORNADO : BLAST;
}

function attachArmadyl(api) {
  const faction = Common.factionByKey("armadyl");
  const [skree, geerin, kilisa] = faction.bodyguards;
  api.registerNpcCombatMethodProvider(faction.general, Combat.createMethod({
    choose: chooseKreeArra,
    reach: REACH,
    reachFor: (attack) => (attack.style === "MELEE" ? 1 : REACH),
    stillValid: clawStillValid,
    // On the attack tick, as captured: spotanim 80 on about 38% of wind attacks across
    // four captures (1054/2741), so 2 in 5 per victim, whatever damage the attack deals.
    onAttack: (npc, attack, target) => {
      if (!attack.room) return;
      const players = Combat.chamberPlayers(npc);
      const victims = players.includes(target) ? players : [target, ...players];
      for (const victim of victims) {
        if (Common.core.Misc.randomInclusive(0, 4) < 2) knockback(npc, victim);
      }
    },
  }), { singleton: false });
  api.registerNpcCombatMethodProvider(skree, Combat.single(SKREE, REACH), { singleton: false });
  api.registerNpcCombatMethodProvider(geerin, Combat.single(GEERIN, REACH), { singleton: false });
  api.registerNpcCombatMethodProvider(kilisa, Combat.single(KILISA, 1), { singleton: false });
}

module.exports = { attachArmadyl };
