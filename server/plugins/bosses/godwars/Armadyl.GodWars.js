"use strict";

/**
 * Kree'arra and his flock, as captured (rsprox). Kree'arra's one attack animation throws either
 * a ranged tornado or a magic blast (equally often in the captures) at every player in the
 * chamber; the magic one rolls against Ranged defence (Wiki). Melee only reaches them with a
 * halberd or salamander (Combat.GodWars deniesMelee).
 *
 * Wiki (Kree'arra, Fight overview): "if no one is targeting Kree'arra, he will fly up to players
 * to use Melee attacks as well" — the claw swipe (cache seq godwars_armadyl_avatar_claw_attack
 * 6981, never seen in rsprox-801 because his fights there are always targeted; max hit 25 from
 * the Wiki infobox). His wind attacks "can knock the player back a tile unless they are standing
 * in the corners" (Wiki, Kree'arra/Strategies): rsprox-801 shows the knock as a one-tile teleport
 * with the stunned animation (848) and spotanim (80) on the attack tick — 66 of his 313 wind
 * attacks in that capture, independent of the damage dealt (47 of the 66 are followed only by
 * 0 hitsplats) — so each wind attack rolls about 1 in 5 per victim as it starts. Ours pushes
 * away from him along the larger axis and falls back to the other when that tile is blocked,
 * so a corner (both blocked) is not knocked.
 */
const Common = require("./Common.GodWars");
const Combat = require("./Combat.GodWars");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const REACH = 8;
const WIND = { start: 51, base: 60, perTile: 8, angle: 15, progress: 64, startHeight: 172, endHeight: 124 };

const TORNADO = { style: "RANGED", anim: 6980, sound: 3870, projectile: { id: 1199, ...WIND }, room: true, maxHit: 69 };
const BLAST = { style: "MAGIC", anim: 6980, sound: 3870, projectile: { id: 1200, ...WIND }, room: true, maxHit: 21, accuracyAs: "RANGED" };
const CLAW = { style: "MELEE", anim: 6981, maxHit: 25 };

/** canMoveIsBlocked's directions for a straight step. */
const STEP_DIRECTION = { "0,1": 1, "-1,0": 3, "1,0": 4, "0,-1": 6 };
const KNOCKBACK_ANIM = 848;
const KNOCKBACK_GFX = 80;
const BUSY_VARBIT = 12393;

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
 * Knocks its player a tile away from Kree'arra, with the captured stunned animation and
 * spotanim; nothing when both tiles away are blocked (a corner). The slide is an exact move
 * under `busy`, as Obor's knockback is: a teleport would need placement, which cancels the
 * player's attack on him this engine, and live keeps that attack going through the knock.
 */
function knockback(npc, player) {
  if (!player?.isPlayer?.()) return;
  const { RegionManager } = Common.core;
  const at = npc.getLocation(), size = npc.getSize?.() ?? 1;
  const to = player.getLocation();
  const cx = at.getX() + (size - 1) / 2, cy = at.getY() + (size - 1) / 2;
  const horizontal = Math.abs(to.getX() - cx) >= Math.abs(to.getY() - cy);
  const awayX = Math.sign(to.getX() - cx) || 1, awayY = Math.sign(to.getY() - cy) || 1;
  const tries = horizontal ? [[awayX, 0], [0, awayY]] : [[0, awayY], [awayX, 0]];
  let dest = null;
  for (const [dx, dy] of tries) {
    if (RegionManager.canMoveIsBlocked(to, STEP_DIRECTION[`${dx},${dy}`], player.getPrivateArea?.())) continue;
    dest = [to.getX() + dx, to.getY() + dy];
    break;
  }
  if (!dest || (player.getAttribute && ObstacleRunner.isBusy(player))) return;
  const sender = player.getPacketSender();
  sender.sendVarbit(BUSY_VARBIT, 1);
  player.performGraphic(Common.graphic(KNOCKBACK_GFX, { height: 124 }));
  ObstacleRunner.run({ player }, [
    { move: dest, anim: KNOCKBACK_ANIM, speed: [0, 20], ticks: 1 },
  ], { onFinish: () => player.isRegistered() && sender.sendVarbit(BUSY_VARBIT, 0) });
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
    // On the attack tick, as captured: about 1 in 5 wind attacks (66 of 313 in rsprox-801)
    // knocks each victim a tile, whatever damage the attack goes on to deal.
    onAttack: (npc, attack, target) => {
      if (!attack.room) return;
      const players = Combat.chamberPlayers(npc);
      const victims = players.includes(target) ? players : [target, ...players];
      for (const victim of victims) {
        if (Common.core.Misc.randomInclusive(0, 4) === 0) knockback(npc, victim);
      }
    },
  }), { singleton: false });
  api.registerNpcCombatMethodProvider(skree, Combat.single(SKREE, REACH), { singleton: false });
  api.registerNpcCombatMethodProvider(geerin, Combat.single(GEERIN, REACH), { singleton: false });
  api.registerNpcCombatMethodProvider(kilisa, Combat.single(KILISA, 1), { singleton: false });
}

module.exports = { attachArmadyl };
