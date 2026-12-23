"use strict";

/**
 * The Echo Dagannoth Kings' fight (Wiki: Dagannoth Kings (Echo)), run on its own tick task for the
 * encounter (Echo.DagannothKings.js starts it; figures in data/dagannoth-kings.json `echo`, facts and
 * their sources in docs/dagannoth-kings.md):
 *
 * - The three kings share one pool of hitpoints: damage to any of them comes off all three.
 * - They attack on one 5-tick cycle: Prime's magic, Supreme's ranged the tick after, Rex's melee
 *   the tick after that, then two quiet ticks. A king who can't attack on his tick (Rex still
 *   walking up) waits for his tick of a later cycle. Rex stands for 5 ticks, then walks up,
 *   through the other kings if they are in his way.
 * - Two kings pray against all three styles; Supreme starts unprotected. Once 250 damage has been
 *   dealt since the prayers last moved, they move on at the start of the next cycle: Rex is left unprotected next, then Prime,
 *   then Supreme again. The cave rumbles and, a tick later, the water creatures round the room
 *   spit poison: one glob at the player's tile, the rest at random floor tiles.
 * - At 350 hitpoints they enrage: all three drop their prayers, and the creatures spit the tick
 *   after Rex's next blow, then every 4th tick.
 * - Poison lands 4 ticks after it is spat and stays on the floor until the kings die. Standing on
 *   it hurts every tick and poisons.
 * - When the pool runs out, the king struck dies; the other two die the tick after.
 */
const Common = require("./Common.DagannothKings");

const ECHO = Common.ECHO;
const ROLES = ["prime", "supreme", "rex"];

const tileKey = (x, y) => `${x},${y}`;
const randomInt = (min, max, random = Math.random) => min + Math.floor(random() * (max - min + 1));

/** Client cycles an Echo king's shot flies: 46 and 5 a tile from his south-west tile. */
function flightCycles(npc, target, arc) {
  return arc.endBase + arc.endPerTile * Common.tileDistance(npc.getLocation(), target.getLocation());
}

/** The king left unprotected after `rotations` prayer changes. */
function unprotectedAfter(rotations) {
  const order = ECHO.prayers.unprotectedOrder;
  return order[rotations % order.length];
}

class EchoFight {
  constructor(session, random = Math.random, { respawned = false } = {}) {
    this.session = session;
    /** Kings back in the room after a kill: Rex walks up at once. */
    this.respawned = respawned;
    this.player = session.player;
    this.kings = session.kings;
    this.core = Common.core;
    this.random = random;
    this.tick = 0;
    this.events = [];
    this.stopped = false;
    this.over = false;
    this.pool = this.kings.prime.getMaxHitpoints();
    /** The player's damage as it is dealt (when each hit is rolled, before it lands). */
    this.dealt = 0;
    this.rotations = 0;
    /** Damage dealt when the prayers last moved: the next change counts from there. */
    this.dealtAtRotation = 0;
    this.rotationDue = false;
    this.enraged = false;
    this.volleys = 0;
    this.poison = new Map();
    this.creatures = [];
  }

  /** Runs `action` `ticks` from now. */
  at(ticks, action) {
    this.events.push({ tick: this.tick + ticks, action });
  }

  start() {
    this.startCycle = this.core.World.getProcessCycle();
    for (const role of ROLES) {
      const king = this.kings[role];
      king.setFlag("combat:no-regen");
      // They walk through one another: Rex comes straight through Supreme to the player.
      king.setFlag(this.core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
      this.pray(king, ECHO.prayers.protectedAtStart.includes(role));
    }
    // Rex stands for his first ticks, then walks up; back after a kill, he walks up at once.
    if (!this.respawned) {
      this.kings.rex.getMovementQueue?.()?.setBlockMovement?.(true);
      this.at(ECHO.rexMovesTicks, () => this.kings.rex.getMovementQueue?.()?.setBlockMovement?.(false));
    }
    this.engage();
    this.alignAttacks();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.events = [];
    this.clearPoison();
    this.resetCamera();
  }

  /** A shake sent with a prayer change stops the tick after, or when the fight ends first. */
  resetCamera() {
    if (!this.shaking) return;
    this.shaking = false;
    this.player.getPacketSender().sendCameraReset?.();
  }

  /** Every tick, before the NPCs take their turns: due events, the kings' cycle, the poison floor. */
  process() {
    if (this.stopped) return;
    this.tick++;
    for (;;) {
      const due = this.events.filter((event) => event.tick <= this.tick);
      if (due.length === 0) break;
      this.events = this.events.filter((event) => event.tick > this.tick);
      for (const event of due) if (!this.stopped) event.action();
      if (this.stopped) return;
    }
    if (this.over) return;
    const phase = this.phase();
    if (phase === ECHO.cycle.offsets.prime && this.rotationDue && !this.enraged) this.rotate();
    if (this.enraged && this.tick >= this.nextEnragedVolley) {
      this.volley();
      this.nextEnragedVolley += ECHO.volley.enraged.everyTicks;
    }
    this.engage();
    this.alignAttacks();
    this.poisonDamage();
  }

  /** Wiki: all three are aggressive wherever the player stands in the room; Rex walks up to them. */
  engage() {
    if (!this.playerPresent()) return;
    for (const role of ROLES) {
      const combat = this.kings[role].getCombat();
      if (this.kings[role].getHitpoints() > 0 && combat.getTarget?.() !== this.player) combat.attack?.(this.player);
    }
  }

  /** Where this tick falls in the kings' cycle: 0 is Prime's tick. */
  phase() {
    const { ticks, firstAttackTicks } = ECHO.cycle;
    return (((this.tick - firstAttackTicks) % ticks) + ticks) % ticks;
  }

  /**
   * Holds each king's attack until his own tick of the cycle. Tasks run before the NPCs each tick, so
   * an attack timer ending on that tick lets him attack then; an attack sets his own 5-tick timer.
   */
  alignAttacks() {
    const { ticks, firstAttackTicks, offsets } = ECHO.cycle;
    for (const role of ROLES) {
      const king = this.kings[role];
      if (!king || king.getHitpoints() <= 0) continue;
      const first = firstAttackTicks + offsets[role];
      const wait = this.tick <= first ? first - this.tick : (ticks - ((this.tick - first) % ticks)) % ticks;
      king.getCombat().extendAttackDelay(wait);
    }
  }

  // ------------------------------------------------------------------ the shared pool

  /** The player's hit on a king as it is rolled: 250 dealt since the last change moves the prayers on, next cycle. */
  onHitQueued(hit) {
    if (this.over || this.enraged) return;
    this.countDealt(this.dealt + Math.max(0, hit.getTotalDamage?.() ?? 0));
  }

  /** Damage dealt so far; damage that never queued as a hit (a reflection) counts as it lands. */
  countDealt(dealt) {
    this.dealt = Math.max(this.dealt, dealt);
    const { damagePerRotation, rotations } = ECHO.prayers;
    if (!this.enraged && this.rotations < rotations && this.dealt - this.dealtAtRotation >= damagePerRotation) this.rotationDue = true;
  }

  /** A hit has come off one king's hitpoints, which are the pool's: the other two follow and show it. */
  onDamageApplied(king, hit) {
    if (this.over) return;
    this.pool = Math.max(0, Math.min(this.pool, king.getHitpoints()));
    this.countDealt(king.getMaxHitpoints() - this.pool);
    if (this.pool <= 0) {
      this.finish(king);
      return;
    }
    for (const role of ROLES) {
      const other = this.kings[role];
      if (other.getHitpoints() <= 0) continue;
      if (other.getHitpoints() !== this.pool) other.setHitpoints(this.pool);
      if (other !== king) other.showHealthBar?.();
    }
    if (!this.enraged && this.pool <= ECHO.enrage.hitpoints) this.enrage();
  }

  // ------------------------------------------------------------------ the prayers

  pray(king, on) {
    const { PrayerHandler } = this.core;
    for (const prayer of [PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.PROTECT_FROM_MISSILES, PrayerHandler.PROTECT_FROM_MAGIC]) {
      king.setPrayerActive(prayer, on);
    }
    king.setHeadIcon(on ? ECHO.prayers.headIcon : -1);
  }

  protecting(role) {
    return this.kings[role].getHeadIcon() === ECHO.prayers.headIcon;
  }

  /**
   * The prayers move on: the king who was open prays again and sends the next one's prayer off.
   * Damage past the 250 doesn't carry over to the next change.
   */
  rotate() {
    this.rotationDue = false;
    this.dealtAtRotation = this.dealt;
    const from = unprotectedAfter(this.rotations);
    this.rotations++;
    const to = unprotectedAfter(this.rotations);
    this.pray(this.kings[from], true);
    this.pray(this.kings[to], false);
    this.transfer(from, [to]);
    this.at(ECHO.volley.afterRotationTicks, () => this.volley());
  }

  enrage() {
    this.enraged = true;
    this.rotationDue = false;
    const open = ROLES.find((role) => !this.protecting(role)) ?? "prime";
    const praying = ROLES.filter((role) => this.protecting(role));
    for (const role of ROLES) this.pray(this.kings[role], false);
    this.transfer(open, praying);
    // Wiki: poison falls every 4th tick, starting right after the melee hit.
    const { ticks, offsets } = ECHO.cycle;
    const after = ((offsets.rex + ECHO.volley.enraged.afterMeleeTicks - this.phase()) % ticks + ticks) % ticks;
    this.nextEnragedVolley = this.tick + (after || ticks);
  }

  /** The prayer passing between kings: a sphere from `from` to each of `to`, a rumble and a shake (2-5 on each axis). */
  transfer(from, to) {
    const { Projectile } = this.core;
    const arc = ECHO.prayers.transfer;
    const source = this.kings[from];
    for (const role of to) {
      const target = this.kings[role];
      if (!source || !target) continue;
      new Projectile(Projectile.centreOf(source), Projectile.centreOf(target), target, Common.cacheId("spotanim", arc.spotanim),
        arc.delay, arc.end, Common.engineHeight(arc.startHeight), Common.engineHeight(arc.endHeight), this.session.area)
        .withAngle(arc.angle).withProgress(arc.progress).sendProjectile();
    }
    const sender = this.player.getPacketSender();
    for (const sound of ECHO.prayers.sounds) sender.sendSoundEffect(sound, 1, 0, 255);
    const CameraShake = require("../../interface/CameraShake.plugin");
    const { axes, random: [low, high] } = ECHO.prayers.shake;
    for (let slot = 0; slot < axes; slot++) CameraShake.send(sender, "combat", slot, randomInt(low, high, this.random), 0, 0);
    this.shaking = true;
    this.at(1, () => this.resetCamera());
  }

  // ------------------------------------------------------------------ the water creatures

  addCreature(npc, submerged) {
    this.creatures.push({ npc, submerged });
  }

  /** The creatures spit poison: one glob at the player's tile, the rest at random floor tiles. */
  volley() {
    if (this.over || !this.playerPresent() || this.creatures.length === 0 || this.lastVolley === this.tick) return;
    this.lastVolley = this.tick;
    const [min, max] = this.volleys === 0 ? ECHO.volley.first : ECHO.volley.later;
    this.volleys++;
    const count = randomInt(min, max, this.random);
    const at = this.player.getLocation();
    const targets = [{ x: at.getX(), y: at.getY(), aimed: true }];
    for (let i = 1; i < count; i++) {
      const tile = this.randomFloorTile();
      if (tile) targets.push({ ...tile, aimed: false });
    }
    const firing = new Map();
    for (const target of targets) {
      const creature = this.creatures[Math.floor(this.random() * this.creatures.length)];
      if (!firing.has(creature)) firing.set(creature, []);
      firing.get(creature).push(target);
    }
    for (const [creature, globs] of firing) this.spit(creature, globs, at);
  }

  spit(creature, globs, facing) {
    const { Animation, Location, Projectile } = this.core;
    const npc = creature.npc;
    if (!npc?.isRegistered?.()) return;
    const from = npc.getLocation();
    if (creature.submerged) {
      creature.submerged = false;
      npc.setNpcTransformationId?.(Common.cacheId("npc", ECHO.creatures.npc));
      const surface = ECHO.creatures.surface;
      this.tileGraphic(Common.cacheId("spotanim", surface.spotanim), from, surface.delay);
      this.areaSound(surface.sound, from);
    }
    npc.setPositionToFace?.(facing);
    npc.performAnimation(new Animation(Common.cacheId("seq", ECHO.creatures.attackSeq)));
    this.areaSound(ECHO.volley.launchSound, from);
    const arc = ECHO.volley.projectile;
    for (const glob of globs) {
      const tile = new Location(glob.x, glob.y, 0);
      new Projectile(from, tile, null, Common.cacheId("spotanim", arc.spotanim), arc.delay, arc.end,
        Common.engineHeight(arc.startHeight), Common.engineHeight(arc.endHeight), this.session.area)
        .withAngle(glob.aimed ? arc.aimedAngle : arc.angle).withProgress(arc.progress).sendProjectile();
      this.tileGraphic(Common.cacheId("spotanim", ECHO.volley.shadow), tile);
      this.at(ECHO.volley.landTicks, () => this.land(glob.x, glob.y));
    }
  }

  /** A random walkable floor tile of the room, or null. */
  randomFloorTile() {
    const { Location, RegionManager } = this.core;
    const floor = ECHO.volley.floor;
    for (let tries = 0; tries < 20; tries++) {
      const x = randomInt(floor.minX, floor.maxX, this.random);
      const y = randomInt(floor.minY, floor.maxY, this.random);
      if (!RegionManager.blocked?.(new Location(x, y, 0), this.session.area)) return { x, y };
    }
    return null;
  }

  // ------------------------------------------------------------------ the poison floor

  land(x, y) {
    if (this.over) return;
    const { GameObject, Location, ObjectManager } = this.core;
    const tile = new Location(x, y, 0);
    const poison = ECHO.poison;
    this.tileGraphic(Common.cacheId("spotanim", poison.splash), tile);
    const key = tileKey(x, y);
    if (this.poison.has(key)) return;
    const loc = new GameObject(Common.cacheId("loc", poison.loc), tile, poison.shape, 0, this.session.area);
    ObjectManager.register(loc, true);
    this.poison.set(key, loc);
  }

  onPoison(at) {
    return at?.getZ?.() === 0 && this.poison.has(tileKey(at.getX(), at.getY()));
  }

  /**
   * Every tick on poison: 6-7 damage, as a poison splat, and poisoned. The floor is no one's attack:
   * nothing reflects it (recoil, Vengeance) and the player doesn't retaliate.
   */
  poisonDamage() {
    if (!this.playerPresent() || !this.onPoison(this.player.getLocation())) return;
    const { CombatFactory, HitDamage, HitMask } = this.core;
    const [min, max] = ECHO.poison.damage;
    this.player.getCombat().getHitQueue().addPendingDamage([new HitDamage(randomInt(min, max, this.random), HitMask.GREEN)]);
    // A poison already running goes on as it is.
    if (!this.player.isPoisoned?.()) CombatFactory.poisonEntity(this.player, ECHO.poison.poisonSeverity);
  }

  clearPoison() {
    const { ObjectManager } = this.core;
    for (const loc of this.poison.values()) ObjectManager.deregister(loc, true);
    this.poison.clear();
  }

  // ------------------------------------------------------------------ the end

  /** The pool is empty: `killed` dies of its hit, the poison goes, and the other two die on the same tick. */
  finish(killed) {
    if (this.over) return;
    this.over = true;
    this.killed = killed;
    this.events = [];
    this.session.onKilled?.();
    this.clearPoison();
    this.resetCamera();
    for (const role of ROLES) {
      const king = this.kings[role];
      if (king === killed) continue;
      king.getCombat().reset?.();
      king.getCombat().setAttackDelay?.(64);
    }
    for (const role of ROLES) {
      const king = this.kings[role];
      if (king === killed || king.getHitpoints() <= 0) continue;
      king.setHitpoints(0);
      king.showHealthBar?.();
    }
    this.at(ECHO.death.completeAfterTicks, () => {
      this.session.onComplete?.(killed);
      this.stopped = true;
    });
  }

  /**
   * Whether `king` falls on the tick the pool ran out instead of the tick after, so goes a tick sooner. As
   * recorded: Supreme does when another king was struck last, and Rex when it was Prime, unless Rex was walking.
   */
  fallsAtOnce(king) {
    const { supreme, rex, prime } = this.kings;
    if (!this.over || king === this.killed || this.killed === supreme) return false;
    if (king === supreme) return true;
    return king === rex && this.killed === prime && this.core.NPCDeathTask.ticksUntilAnimation(king) === 0;
  }

  // ------------------------------------------------------------------ helpers

  playerPresent() {
    const player = this.player;
    return player.isRegistered?.() !== false && player.getHitpoints() > 0 && player.getPrivateArea?.() === this.session.area;
  }

  tileGraphic(graphicId, location, delay = 0) {
    if (!Number.isInteger(graphicId) || graphicId < 0) return;
    this.player.getPacketSender().sendGraphic(this.core.Graphic.delayed(graphicId, delay), location);
  }

  areaSound(soundId, at, delay = 0) {
    this.player.getPacketSender().sendAreaSound(soundId, at.getX(), at.getY(), at.getZ(), 1, delay, ECHO.attacks.soundRange);
  }
}

// -------------------------------------------------------------------- the kings' own attacks

/** Prime's and Supreme's Echo shots: the launch, as live sends it. */
function launch(npc, target, role) {
  const { Animation, Projectile } = Common.core;
  const attack = ECHO.attacks[role];
  const arc = attack.arc;
  npc.performAnimation(new Animation(role === "prime" ? Common.ANIM.primeMagic : Common.ANIM.supremeRange));
  const from = npc.getLocation();
  target.getPacketSender?.()?.sendAreaSound(attack.launchSound, from.getX(), from.getY(), from.getZ(), 1, 0, ECHO.attacks.soundRange);
  new Projectile(Projectile.centreOf(npc), target.getLocation(), target, Common.cacheId("spotanim", attack.projectile),
    arc.delay, flightCycles(npc, target, arc), Common.engineHeight(arc.startHeight), Common.engineHeight(arc.endHeight), npc.getPrivateArea())
    .withSource(npc).withAngle(arc.angle).withProgress(arc.progress).sendProjectile();
}

/** Ticks from an Echo shot's cast to its hitsplat: the whole ticks of its flight. */
function landTicks(cycles) {
  return Math.max(1, Math.floor(cycles / 30));
}

/**
 * The shot's hit and its impact: decided as it is cast, the impact sent then with the flight's
 * delay (a hit and a miss look and sound different), the hitsplat after the flight's whole ticks.
 */
function shotHit(npc, target, role, method) {
  const { Graphic, PendingHit } = Common.core;
  const attack = ECHO.attacks[role];
  const cycles = flightCycles(npc, target, attack.arc);
  const hit = new PendingHit(npc, target, method, landTicks(cycles));
  const impact = hit.isAccurate() ? attack.hit : attack.miss;
  const spotanim = Common.cacheId("spotanim", impact.spotanim);
  if (spotanim >= 0) target.performGraphic(Graphic.delayed(spotanim, cycles, impact.height));
  const at = target.getLocation();
  target.getPacketSender?.()?.sendAreaSound(impact.sound, at.getX(), at.getY(), at.getZ(), 1, cycles, ECHO.attacks.soundRange);
  return [hit];
}

/** The fight for an encounter, on its own tick task. */
function begin(session, random, options) {
  const fight = new EchoFight(session, random, options);
  session.fight = fight;
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      if (fight.stopped || session.ended) {
        fight.stop();
        this.stop();
        return;
      }
      fight.process();
    }
  })());
  fight.start();
  return fight;
}

module.exports = { begin, EchoFight, launch, shotHit, flightCycles, landTicks, unprotectedAfter };
