"use strict";

/**
 * What Zulrah leaves on the shrine: venom clouds and snakelings.
 *
 * Wiki ("Zulrah/Strategies"):
 * - A cloud covers 3x3 tiles and hurts whoever stands in it every tick, with venom damage that
 *   does not envenom.
 * - Snakelings attack with melee or magic, never both, and envenom like Zulrah. They have 1
 *   hitpoint, die after 40 seconds and die with Zulrah.
 * Wiki ("Snakeling"): melee (2045) max 15, magic (2046) max 13, attack speed 3.
 * rsprox 820/1161/3276/1157 & sampled ticks of Kills 1, 2, 5, and 7 in normal-world 241/911521
 * (c3e724855b63454b9477ec92b5ecc275): each cloud lasts 30 ticks (69/69 unbroken natural
 * expirations, with 0/69 expiry sounds) and lands with area sound 1930 range 4 (122/122); a
 * snakeling is magic about half the time (38/77 in 1161/3276), rises with anim 2413 and area sound
 * 797 range 3 (43/43), stays put until it wakes 3 ticks after landing, then walks or attacks; melee snakelings play synth sound 794 (23/23); the
 * magic one's projectile 1230 flies from cycle 10 to 30 at heights 15 to 16, slope 0, from 92/128
 * along its tile, with area sound 224 range 3 (73/73) and no impact sound (0/73). On Zulrah's
 * death each snakeling turns into 2047 as it dies.
 * Near-Reality: the 1-4 per-tick cloud damage range, the magic snakeling's 6-tile reach, and melee
 * hits landing at once.
 */

const Shared = require("./Shared.Zulrah");
const CombatAchievements = require("./CombatAchievements.Zulrah");

const CLOUD = { ticks: 30, damage: [1, 4] };
const SNAKELING = {
  lifeTicks: 67,
  wakeTicks: 3,
  magicChance: 0.5,
  speed: 3,
  melee: { max: 15, range: 1 },
  magic: { max: 13, range: 6, projectile: { id: 1230, start: 10, end: 30, from: 15, to: 16, angle: 0, progress: 92 } },
  anim: { attack: 1741, spawn: 2413 },
  venom: 6,
};

let SnakelingMethod = null;

/** Zulrah and its snakelings envenom whenever an attack lands, prayer or not (Wiki). */
function envenom(hit) {
  const target = hit.getTarget();
  if (!hit.isAccurate() || !target || target.getHitpoints() <= 0) return;
  Shared.core().CombatFactory.poisonEntity(target, SNAKELING.venom, 2);
}

function snakelingMethod() {
  if (SnakelingMethod) return SnakelingMethod;
  const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit, Projectile } = Shared.core();
  SnakelingMethod = class extends CombatMethod {
    constructor(magic) {
      super();
      this.magic = magic;
      this.def = magic ? SNAKELING.magic : SNAKELING.melee;
      this.hitDelay = 1;
    }

    type() {
      return this.magic ? CombatType.MAGIC : CombatType.MELEE;
    }

    attackSpeed() {
      return SNAKELING.speed;
    }

    attackDistance() {
      return this.def.range;
    }

    start(npc, target) {
      npc.performAnimation(new Animation(SNAKELING.anim.attack));
      this.hitDelay = 0;
      if (!this.magic) {
        Shared.sound(target, Shared.SOUND.SNAKELING_MELEE);
        return;
      }
      const p = this.def.projectile;
      const end = p.end;
      Projectile.createProjectile(npc, target, p.id, p.start, end, p.from, p.to).withAngle(p.angle).withProgress(p.progress).sendProjectile();
      Shared.areaSound(target, Shared.SOUND.SNAKELING_MAGIC, npc.getLocation());
      this.hitDelay = Math.max(1, Math.ceil(end / 30));
    }

    hits(npc, target) {
      const hit = new PendingHit(npc, target, this, this.hitDelay);
      CombatFactory.applyStyleDamage(hit, this.def.max);
      return [hit];
    }

    handleAfterHitEffects(hit) {
      envenom(hit);
    }
  };
  return SnakelingMethod;
}

const MeleeSnakeling = () => class extends snakelingMethod() { constructor() { super(false); } };
const MagicSnakeling = () => class extends snakelingMethod() { constructor() { super(true); } };

class Hazards {
  constructor(fight) {
    this.fight = fight;
    this.clouds = [];
    this.snakelings = new Set();
  }

  // ---------------------------------------------------------------- clouds

  /** A cloud centred on `centre`; the 3x3 loc sits on the tile south-west of it. */
  addCloud(centre) {
    const { GameObject, ObjectManager, Location } = Shared.core();
    // A second cloud on the same centre is the same loc: it just lasts from now.
    const existing = this.clouds.find((cloud) => cloud.centre.x === centre.x && cloud.centre.y === centre.y);
    if (existing) {
      existing.left = CLOUD.ticks;
      return;
    }
    const object = new GameObject(Shared.OBJECT.VENOM_CLOUD, new Location(centre.x - 1, centre.y - 1, 0), 10, 0, this.fight.area);
    ObjectManager.register(object, true);
    Shared.areaSound(this.fight.player, Shared.SOUND.CLOUD_LAND, centre);
    this.clouds.push({ object, centre, left: CLOUD.ticks });
  }

  tickClouds(player) {
    const { HitDamage, HitMask } = Shared.core();
    const here = player.getLocation();
    for (const cloud of [...this.clouds]) {
      if (cloud.left-- <= 0) {
        this.removeCloud(cloud);
        continue;
      }
      if (player.getHitpoints() <= 0) continue;
      if (Math.abs(here.getX() - cloud.centre.x) > 1 || Math.abs(here.getY() - cloud.centre.y) > 1) continue;
      const damage = Shared.randomInt(this.fight.random, ...CLOUD.damage);
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.GREEN)]);
      CombatAchievements.avoidableDamage(this.fight, damage);
    }
  }

  removeCloud(cloud) {
    const { ObjectManager } = Shared.core();
    this.clouds.splice(this.clouds.indexOf(cloud), 1);
    ObjectManager.deregister(cloud.object, true);
  }

  // ---------------------------------------------------------------- snakelings

  addSnakeling(tile) {
    const { Animation } = Shared.core();
    const magic = this.fight.random() < SNAKELING.magicChance;
    const id = magic ? Shared.NPC.SNAKELING_MAGIC : Shared.NPC.SNAKELING_MELEE;
    const npc = this.fight.spawnNpc(id, tile);
    if (!npc) return null;
    npc.__zulrahLeft = SNAKELING.lifeTicks;
    npc.performAnimation(new Animation(SNAKELING.anim.spawn));
    Shared.areaSound(this.fight.player, Shared.SOUND.SNAKELING_LAND, tile);
    // rsprox 3276: it stays where it landed, facing the player, until it wakes 3 ticks later;
    // only then does it walk or attack.
    npc.__zulrahWakesAt = SNAKELING.lifeTicks - SNAKELING.wakeTicks;
    npc.getMovementQueue?.().setBlockMovement?.(true);
    npc.setMobileInteraction?.(this.fight.player);
    this.snakelings.add(npc);
    return npc;
  }

  tickSnakelings(player) {
    for (const npc of [...this.snakelings]) {
      if (npc.getHitpoints() <= 0 || !npc.isRegistered()) {
        this.snakelings.delete(npc);
        continue;
      }
      if (--npc.__zulrahLeft <= 0) {
        this.kill(npc);
        continue;
      }
      if (npc.__zulrahLeft > npc.__zulrahWakesAt) continue;
      if (npc.__zulrahLeft === npc.__zulrahWakesAt) npc.getMovementQueue?.().setBlockMovement?.(false);
      const target = npc.getCombat().getTarget();
      if (target !== player && player.getHitpoints() > 0) npc.getCombat().attack(player);
    }
  }

  /** A snakeling dies as if hit for its last hitpoint. */
  kill(npc) {
    const { HitDamage, HitMask } = Shared.core();
    this.snakelings.delete(npc);
    if (npc.getHitpoints() <= 0) return;
    npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(npc.getHitpoints(), HitMask.RED)]);
  }

  // ---------------------------------------------------------------- the fight

  tick(player) {
    this.tickClouds(player);
    this.tickSnakelings(player);
  }

  /** Zulrah is dead: its snakelings die (as 2047, rsprox) and its clouds clear. */
  clearOnDeath() {
    for (const npc of [...this.snakelings]) {
      if (npc.getHitpoints() > 0) npc.setNpcTransformationId?.(Shared.NPC.SNAKELING_DEAD);
      this.kill(npc);
    }
    for (const cloud of [...this.clouds]) this.removeCloud(cloud);
  }

  /** The fight is over without a kill: everything just goes. */
  remove() {
    for (const npc of [...this.snakelings]) Shared.api().removeNpc(npc);
    this.snakelings.clear();
    for (const cloud of [...this.clouds]) this.removeCloud(cloud);
  }
}

module.exports = { Hazards, CLOUD, SNAKELING, envenom, MeleeSnakeling, MagicSnakeling };
