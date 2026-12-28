"use strict";

/**
 * The surface Lizardman shamans (the Canyon, the Caves and the Temple): ranged and melee attacks, the
 * acid spit, the jump and the three exploding spawns. The Chambers of Xeric's are
 * minigames/cox/Shamans.ChambersOfXeric.js.
 *
 * rsprox 3276, ticks 6621-6700 (the temple's shamans, 8565):
 * - Ranged: 7193, projectile 1291 from 61 client cycles, sound 385. Acid: 7193, projectile 1293
 *   ending at cycle 90 (3 tiles), 120 (4) or 150 (7), then gfx 1294 and sound 1070 on the tile.
 * - Jump: 7152 and sound 2467; 6 ticks later down around where the player stood, 6946 and sound 1695.
 * - Spawns: the shaman plays 7157; 2 ticks later the spawns (6768) appear with 7160 and sound 3033,
 *   walk after the player from 3 ticks on, play 7159 with sound 665 5 to 7 ticks after appearing and
 *   burst 3 ticks after that (gfx 1295, sound 1021).
 * Wiki (Lizardman shaman and its Strategies): max hits 31 melee and 21 ranged; acid 25-30, poison 10,
 * stopped by a full Shayzien (5) set; jump 20-25 on 3x3 (2x2 in the temple), not used if the landing is
 * obstructed; one spawn under the player (the first to explode) and two beside, 5-10 by proximity in 2
 * tiles (1 in the temple).
 * Not recorded or on the Wiki, ours: how often each attack is picked, the acid poisoning 1 time in 4,
 * its splash reaching 1 tile, 33 ticks between spawn casts, melee 7158.
 */

const SHAMANS = [6766, 6767, 7744, 7745, 8565];
const TEMPLE_SHAMAN = 8565;
const SPAWN = 6768;
const MAX_HIT = { MELEE: 31, RANGED: 21 };
const ANIM = { RANGED: 7193, MELEE: 7158, JUMP: 7152, LAND: 6946, SUMMON: 7157, APPEAR: 7160, EXPLODE: 7159 };
const JUMP_TICKS = 6;
const SUMMON_COOLDOWN = 33;
/** Shayzien (5): gloves, boots, helm, greaves, body. */
const SHAYZIEN = [13377, 13378, 13379, 13380, 13381];

let api;
let core;

function later(ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(ticks); }
    execute() {
      this.stop();
      action();
    }
  })());
}

const alive = (entity) => entity.isRegistered() && entity.getHitpoints() > 0;

/** The target is still where this shaman's effects can reach it. */
function inReach(npc, player) {
  return alive(player) && player.getPrivateArea() === npc.getPrivateArea()
    && player.getLocation().getDistance(npc.getLocation()) <= 32;
}

function sound(id, at, radius, delay = 0) {
  core.Sounds.playAreaSound({ soundId: id, x: at.getX(), y: at.getY(), level: at.getZ(), radius, delay });
}

/** `source` is the shaman for its own attacks; its spawns' explosions name nobody. */
function damage(player, amount, source = null) {
  const hit = new core.HitDamage(amount, core.HitMask.RED).markAttack();
  if (source) hit.setSource(source);
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

/** A protectable hit that rolls accuracy: the protection prayer stops it all. */
function strike(npc, player, type, maxHit, delay) {
  const { PendingHit, CombatFactory, CombatMethod, PrayerHandler } = core;
  const method = new (class extends CombatMethod {
    type() { return type; }
    hits() { return []; }
  })();
  const hit = new PendingHit(npc, player, method, delay);
  CombatFactory.applyStyleDamage(hit, maxHit, { bypassProtectionPrayer: true });
  const prayer = type === core.CombatType.MELEE ? PrayerHandler.PROTECT_FROM_MELEE : PrayerHandler.PROTECT_FROM_MISSILES;
  if (PrayerHandler.isActivated(player, prayer)) {
    for (const part of hit.getHits()) part.setDamage(0);
    hit.updateTotalDamage();
  }
  player.getCombat().getHitQueue().addPendingHit(hit, core.World.getProcessCycle() + delay);
}

/** Returns the ticks until the projectile lands. */
function spit(npc, to, lockOn, id, angle, endHeight, endAt) {
  const { Projectile } = core;
  const from = Projectile.centreOf(npc);
  const end = endAt(from.getDistance(to));
  new Projectile(from, to, lockOn, id, 61, end, 55, endHeight, npc.getPrivateArea())
    .withAngle(angle)
    .withProgress(128)
    .sendProjectile();
  return Projectile.ticksToLand(end);
}

function ranged(npc, player) {
  npc.performAnimation(new core.Animation(ANIM.RANGED));
  sound(385, core.Projectile.centreOf(npc), 10);
  const delay = spit(npc, player.getLocation().clone(), player, 1291, 5, 36, (tiles) => 61 + 5 * tiles);
  strike(npc, player, core.CombatType.RANGED, MAX_HIT.RANGED, delay);
}

function melee(npc, player) {
  npc.performAnimation(new core.Animation(ANIM.MELEE));
  strike(npc, player, core.CombatType.MELEE, MAX_HIT.MELEE, 0);
}

/** The share of the acid a player takes: a fifth less for each Shayzien (5) piece worn. */
function acidShare(player) {
  const worn = player.getEquipment().getItems().filter((item) => SHAYZIEN.includes(item?.getId?.())).length;
  return Math.max(0, 1 - worn * 0.2);
}

function acid(npc, player) {
  npc.performAnimation(new core.Animation(ANIM.RANGED));
  sound(385, core.Projectile.centreOf(npc), 10);
  const tile = player.getLocation().clone();
  const delay = spit(npc, tile, null, 1293, 30, 1,
    (tiles) => (tiles <= 3 ? 90 : tiles <= 5 ? 120 : tiles <= 8 ? 150 : 180));
  later(delay, () => {
    if (!npc.isRegistered()) return;
    player.getPacketSender().sendGlobalGraphic(new core.Graphic(1294), tile);
    sound(1070, tile, 8);
    if (!inReach(npc, player) || player.getLocation().getDistance(tile) > 1) return;
    const amount = Math.floor(core.Misc.randomInclusive(25, 30) * acidShare(player));
    if (amount > 0) damage(player, amount, npc);
    // Severity is hit x 5 (Wiki: poison 10).
    if (core.Misc.randomInclusive(0, 3) === 0) core.CombatFactory.poisonEntity(player, 50);
  });
}

/** Lands a square of the shaman's own size with the player's tile as its north-east (Wiki); false if it is obstructed. */
function jump(npc, player) {
  const { Location, RegionManager, Animation } = core;
  const at = player.getLocation().clone();
  const size = npc.getSize();
  const landing = new Location(at.getX() - size + 1, at.getY() - size + 1, at.getZ());
  for (let dx = 0; dx < size; dx++) {
    for (let dy = 0; dy < size; dy++) {
      const tile = new Location(landing.getX() + dx, landing.getY() + dy, landing.getZ());
      if (RegionManager.blocked(tile, npc.getPrivateArea())) return false;
    }
  }
  npc.__shamanJumping = true;
  npc.getMovementQueue().reset();
  npc.performAnimation(new Animation(ANIM.JUMP));
  sound(2467, npc.getLocation(), 8);
  later(JUMP_TICKS, () => {
    if (!alive(npc)) return;
    npc.moveTo(landing);
    npc.performAnimation(new Animation(ANIM.LAND));
    sound(1695, at, 8);
    const where = player.getLocation();
    const under = (value, from) => value >= from && value < from + size;
    if (inReach(npc, player) && under(where.getX(), landing.getX()) && under(where.getY(), landing.getY())) {
      damage(player, core.Misc.randomInclusive(20, 25), npc);
    }
  });
  later(JUMP_TICKS + 2, () => {
    npc.__shamanJumping = false;
    if (alive(npc) && inReach(npc, player)) npc.getCombat().attack(player);
  });
  return true;
}

function summon(npc, player) {
  npc.performAnimation(new core.Animation(ANIM.SUMMON));
  later(2, () => {
    if (!alive(npc) || !inReach(npc, player)) return;
    const { Location, RegionManager } = core;
    const under = player.getLocation().clone();
    sound(3033, under, 8);
    // Under the player first (it bursts first), then two beside.
    const tiles = [under];
    for (const [dx, dy] of [[-1, 0], [0, -1], [1, 0], [0, 1]]) {
      const tile = new Location(under.getX() + dx, under.getY() + dy, under.getZ());
      if (tiles.length < 3 && !RegionManager.blocked(tile, npc.getPrivateArea())) tiles.push(tile);
    }
    tiles.forEach((tile, index) => spawn(npc, player, tile, index === 0 ? 5 : 7));
  });
}

function spawn(shaman, player, tile, explodeAfter) {
  const minion = api.spawnNpc({ id: SPAWN, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0,
    owner: shaman.getPrivateArea() ? player : undefined });
  if (!minion) return;
  minion.performAnimation(new core.Animation(ANIM.APPEAR));
  const radius = shaman.getId() === TEMPLE_SHAMAN ? 1 : 2;
  for (let tick = 3; tick < explodeAfter; tick++) {
    later(tick, () => {
      if (!minion.isRegistered() || !inReach(shaman, player)) return;
      const at = minion.getLocation();
      const to = player.getLocation();
      const next = new core.Location(at.getX() + Math.sign(to.getX() - at.getX()),
        at.getY() + Math.sign(to.getY() - at.getY()), at.getZ());
      if (!core.RegionManager.blocked(next, minion.getPrivateArea())) minion.getMovementQueue().addSteps(next);
    });
  }
  later(explodeAfter, () => {
    if (!minion.isRegistered()) return;
    minion.getMovementQueue().reset();
    minion.performAnimation(new core.Animation(ANIM.EXPLODE));
    sound(665, minion.getLocation(), 5, 20);
    later(3, () => {
      if (!minion.isRegistered()) return;
      const at = minion.getLocation().clone();
      player.getPacketSender().sendGlobalGraphic(new core.Graphic(1295), at);
      sound(1021, at, 8);
      const distance = player.getLocation().getDistance(at);
      if (inReach(shaman, player) && distance <= radius) {
        damage(player, core.Misc.randomInclusive(5, 10 - Math.floor(distance * 2.5)));
      }
      api.removeNpc(minion);
    });
  });
}

function attack(npc, player) {
  const adjacent = beside(npc, player);
  let style = core.Misc.randomInclusive(0, adjacent ? 7 : 6);
  const now = core.World.getProcessCycle();
  if (style === 6 && !(npc.__shamanSummonAt > now)) {
    npc.__shamanSummonAt = now + SUMMON_COOLDOWN;
    return summon(npc, player);
  }
  if (style === 5 && jump(npc, player)) return undefined;
  if (style === 4) return acid(npc, player);
  if (style === 7) return melee(npc, player);
  return ranged(npc, player);
}

/** Beside the shaman's square, diagonals included (Wiki: they can melee diagonally). */
function beside(npc, player) {
  const at = npc.getLocation();
  const to = player.getLocation();
  const size = npc.getSize();
  const x = to.getX() - at.getX();
  const y = to.getY() - at.getY();
  return x >= -1 && x <= size && y >= -1 && y <= size;
}

function combatMethod() {
  return class LizardmanShamanCombat extends core.CombatMethod {
    type() { return core.CombatType.RANGED; }
    attackDistance() { return 8; }
    attackSpeed() { return 4; }
    canAttack(npc) { return !npc.__shamanJumping; }
    start(npc, target) {
      if (!target?.isPlayer?.()) return;
      attack(npc, target.getAsPlayer());
    }
    hits() { return []; }
  };
}

module.exports = {
  name: "LizardmanShaman",
  description: "The Kourend lizardman shamans' attacks: ranged, melee, acid spit, jump and exploding spawns.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.registerNpcCombatMethodProvider(SHAMANS, combatMethod(), { singleton: false });
  },
  TEMPLE_SHAMAN,
  _test: { attack, jump, summon, acidShare, beside, ranged, acid },
};
