"use strict";

/**
 * The burrowed ("car") phase, from delve 5 (Wiki):
 * - After the shield, the Doom burrows (14709) and rocks fall around the arena; for a moment
 *   nothing it does can hurt the player.
 * - It looks at which of the eight compass directions the player is in from its centre and
 *   places an eye four tiles past the player that way, then charges straight there, breaking
 *   rocks and trampling whoever it crosses (10 damage at delve 5, 20 at 6, 30 at 7, 40 from 8),
 *   shoving anyone left under it.
 * - Delve 5: two zooms. From delve 6: three, each followed by 1-3 orbs (by distance travelled)
 *   and a car slam, which breaks every rock within 15 tiles that no other rock shelters and hits
 *   anyone no rock shelters. A rock under its centre ("rockblock") stops the whole slam.
 * - It charges its beam throughout; any hit resets the charge. Fewer rocks fall from delve 8,
 *   and it moves much faster (about 4 tiles a tick at delve 5, there in 1-2 ticks from 8).
 * - Then it surfaces, volatile earth appear, and the rotation goes on to the shockwave.
 * Capture (delve 5):
 * - As the shield breaks: anim 12420 with graphic 3375, and rocks fall (graphic 2529, delayed per
 *   tile) on 24 tiles; the rocks (57286) stand 6 ticks later, over any acid.
 * - 5 ticks after burrowing it becomes 14709 (the HUD with its real hitpoints), charging for 600
 *   cycles (20 ticks); each hit restarts the charge.
 * - 3 ticks later the eye (graphic 3416, and 3415 with delay 60) marks where its centre will stop:
 *   from its centre, the compass direction of where the player was a tick before, as far as the
 *   player is plus four. 3 ticks after the eye it moves there, 4 tiles a tick (anim 12417 with
 *   graphic 3371): each tick a teleport and an exact_move from the tile it left, delay1 0, delay2
 *   30, angle the direction of travel (768 north-west, 1536 east), npc.exactMove's defaults.
 *   Rocks in the way break (graphic 2699) and any acid under them is back.
 * - Burrowed, it isn't locked on to the player: it turns to the corner tile it will stop on as
 *   the eye appears, and to the player's tile once, the tick after it stops (face coord).
 * - The next eye comes 9 ticks after it stops; after the second zoom it surfaces 5 ticks later
 *   (12418 with graphic 3372).
 * Capture (delves 6-8; rsprox 1164, 1168):
 * - It moves 4 tiles a tick at delve 6, 6 at delve 7 and 8 at delve 8.
 * - Its orbs come with no animation: a projectile from the centre it stood on at the tick's start
 *   (cycles 0 to 90, heights 387 to 100, angle 30, progress 147), every other tick from its
 *   transform (the 7th, 9th, ...) while it moves and on its slam tick. Two or three a zoom.
 * - The tick after it stops it slams: anim 12419 with graphic 3373, both delayed 120 cycles.
 *   6 ticks later the floor ripples out from its centre (graphics 3405-3407 on every floor tile
 *   in 15 that no rock shelters, delayed a cycle a tile past the second) and the hit lands; the
 *   rocks it breaks go the tick after (graphic 2699). The next eye comes 10 ticks after the slam;
 *   after the third it surfaces as the floor ripples.
 * Guesses: 16 rocks from delve 8; 3 ticks of grace; the slam's damage (as a shockwave, 26-42).
 */

const CameraShake = require("../../interface/CameraShake.plugin");
const Shared = require("./Shared.DoomOfMokhaiotl");
const { ORB } = require("./Boss.DoomOfMokhaiotl");

const ANIM = { MOVE: 12417, EMERGE: 12418, SLAM: 12419, BURROW: 12420, IDLE: 12421 };
const GFX = {
  MOVE: 3371, EMERGE: 3372, SLAM: 3373, BURROW: 3375, IDLE: 3376,
  EYE: 3416, EYE_MOVE: 3415, ROCK_FALL: 2529, RUBBLE: 2699,
  /** Capture: the slam's ripple, one of the three on each tile (as the shockwave's). */
  FLOOR_SLAM: [3405, 3406, 3407],
};
const BURROW = {
  grace: 3, rocks: [24, 28], fewerRocks: 16, rocksLand: 6, transform: 5, firstEye: 3, eyeTicks: 3,
  charge: 20, nextEye: 9, surface: 5, slamReach: 15, slamDamage: [26, 42],
  /** Capture (delves 6-8): the slam's anim and graphic delay, when it lands, the next eye, and surfacing after the last. */
  slamDelay: 120, slamLands: 6, nextEyeAfterSlam: 10, surfaceAfterSlam: 6,
  /** Capture: the ripple's delay on a tile is its distance from the centre less this, in cycles. */
  rippleFrom: 2,
  /** Capture: burrowed orbs, every other tick from its transform. */
  orbEvery: 2,
  orbFlight: { delay: 0, end: 90, startHeight: 387, endHeight: 100, angle: 30, progress: 147 },
  /** Capture: every falling rock's graphic has delay 20. */
  fallDelay: 20,
  /** Capture: burrowed, graphic 3414 in spotanim slot 2 each tick, except one a hit restarts the charge. */
  chargeGfx: 3414, chargeSlot: 2,
  /** Capture: the charge bar runs 600 cycles; the camera shakes (random 5 on each axis) until it turns. */
  chargeCycles: 600,
  shake: 5,
};
const TRAMPLE = { 5: 10, 6: 20, 7: 30 };
/** Capture: tiles a tick, by delve. */
const SPEED = { 5: 4, 6: 4, 7: 6 };
/** Where the Doom's south-west tile may go (delve 1's frame): its 5x5 stays on the arena floor. */
const BOUNDS = { minX: 1299, maxX: 1319, minY: 9561, maxY: 9581 };

function inBounds(tile) {
  const at = Shared.frame(tile);
  return at.x >= BOUNDS.minX && at.x <= BOUNDS.maxX && at.y >= BOUNDS.minY && at.y <= BOUNDS.maxY;
}

function trample(level) {
  return TRAMPLE[level] ?? 40;
}

function speed(level) {
  return SPEED[level] ?? 8;
}

/** The tiles strictly between two tiles, along a straight line. */
function between(from, to) {
  const tiles = [];
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  for (let step = 1; step < steps; step++) {
    tiles.push({ x: Math.round(from.x + ((to.x - from.x) * step) / steps), y: Math.round(from.y + ((to.y - from.y) * step) / steps) });
  }
  return tiles;
}

/** The compass direction (dx, dy) of `to` seen from `from`. */
function octant(from, to) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const index = Math.round(angle / (Math.PI / 4));
  return { dx: Math.round(Math.cos(index * Math.PI / 4)) || 0, dy: Math.round(Math.sin(index * Math.PI / 4)) || 0 };
}

class BurrowPhase {
  constructor(run) {
    this.run = run;
    this.step = null;
  }

  get centre() {
    const at = this.run.boss.getLocation();
    return { x: at.getX() + 2, y: at.getY() + 2 };
  }

  start() {
    const { Animation } = Shared.core();
    const run = this.run;
    const boss = run.boss;
    run.attacks.phase = "burrow";
    run.immuneUntil = run.ticks + BURROW.grace;
    boss.setMobileInteraction?.(null);
    boss.performAnimation(new Animation(ANIM.BURROW));
    boss.performGraphic(Shared.gfx(GFX.BURROW));
    this.dropRocks(run.level >= 8 ? BURROW.fewerRocks : Shared.random(...BURROW.rocks));
    this.zoomsLeft = run.level >= 6 ? 3 : 2;
    this.firesAt = Infinity;
    this.step = null;
    const sender = run.player.getPacketSender();
    for (const axis of [0, 1, 2]) CameraShake.send(sender, "doom", axis, BURROW.shake, 0, 0);
    run.attacks.after(BURROW.transform, () => {
      sender.sendCameraReset?.();
      boss.setNpcTransformationId(Shared.NPC.DOOM_BURROWED);
      boss.performAnimation(new Animation(ANIM.IDLE));
      this.transformedAt = run.ticks;
      this.restartCharge();
      this.step = { name: "wait", at: run.ticks + BURROW.firstEye };
      run.updateHud(true);
    });
  }

  restartCharge() {
    this.firesAt = this.run.ticks + BURROW.charge;
    this.restartedAt = this.run.ticks;
    Shared.chargeBar(this.run.boss, BURROW.chargeCycles);
  }

  /** Rocks fall on free tiles away from the Doom and the player, landing 6 ticks later. */
  dropRocks(count) {
    const run = this.run;
    const player = Shared.tileOf(run.player);
    // Capture: one falls on the Doom's centre tile; the rest anywhere free, beside or under it too.
    const centre = this.centre;
    const tiles = run.hazards.rockAt(centre.x, centre.y) ? [] : [{ x: centre.x, y: centre.y, z: 0 }];
    for (let attempt = 0; tiles.length < count && attempt < 400; attempt++) {
      const tile = run.tile({ x: Shared.random(Shared.FLOOR.minX, Shared.FLOOR.maxX), y: Shared.random(BOUNDS.minY, Shared.FLOOR.maxY), z: 0 });
      if (!Shared.onFloor(tile) || !Shared.floorFree(run.area, tile)) continue;
      if (tile.x === player.x && tile.y === player.y) continue;
      if (run.hazards.rockAt(tile.x, tile.y) || tiles.some((other) => other.x === tile.x && other.y === tile.y)) continue;
      tiles.push(tile);
    }
    for (const tile of tiles) Shared.graphicAt(run.player, GFX.ROCK_FALL, tile, { delay: BURROW.fallDelay });
    const { SOUND } = Shared;
    Shared.sound(run.player, SOUND.BURROW_RUMBLE, { loops: 5 });
    Shared.sound(run.player, SOUND.BURROW_ROCKS_FALL, { delay: 45 });
    Shared.sound(run.player, SOUND.BURROW_ROCKS_LAND, { delay: 160 });
    run.attacks.after(BURROW.rocksLand, () => tiles.forEach((tile) => run.hazards.addRock(tile)));
  }

  /** Any hit resets the charge (Wiki). */
  hit() {
    if (this.run.attacks.phase !== "burrow" || !Number.isFinite(this.firesAt)) return;
    this.restartCharge();
    // Hits come after the tick's charge graphic: none on a tick a hit restarts it (capture).
    Shared.withdrawChargeGraphic(this.run.boss, BURROW.chargeSlot);
  }

  tick() {
    const run = this.run;
    if (run.ticks >= this.firesAt) {
      Shared.fireBeam(run, run.delve.beam);
      this.restartCharge();
    }
    if (Number.isFinite(this.firesAt) && this.restartedAt !== run.ticks) {
      const graphic = Shared.gfx(BURROW.chargeGfx);
      if (run.boss.performGraphicInSlot) run.boss.performGraphicInSlot(BURROW.chargeSlot, graphic);
      else run.boss.performGraphic(graphic);
    }
    const step = this.step;
    if (!step) return;
    const due = run.ticks >= step.at;
    switch (step.name) {
      case "wait":
        if (due) this.aim();
        break;
      case "eye":
        if (due) {
          step.name = "move";
          this.move();
        }
        break;
      case "move":
        this.move();
        break;
      case "slam":
        if (due) this.slam();
        break;
      case "landing":
        if (due) this.slamLands();
        break;
      case "done":
        if (due) this.surface();
        break;
    }
  }

  /** The eye: the compass direction of the player's last tile, as far as they are plus four. */
  aim() {
    const run = this.run;
    const centre = this.centre;
    // Tasks run before movement, so this is where the player stood at the end of last tick.
    const player = Shared.tileOf(run.player);
    const { dx, dy } = octant(centre, player);
    let reach = Math.max(Math.abs(player.x - centre.x), Math.abs(player.y - centre.y)) + 4;
    let target = { x: centre.x - 2 + dx * reach, y: centre.y - 2 + dy * reach };
    while (reach > 0 && !inBounds(target)) {
      reach--;
      target = { x: centre.x - 2 + dx * reach, y: centre.y - 2 + dy * reach };
    }
    const eye = { x: target.x + 2, y: target.y + 2, z: 0 };
    Shared.graphicAt(run.player, GFX.EYE, eye);
    Shared.graphicAt(run.player, GFX.EYE_MOVE, eye, { delay: 60 });
    const at = run.boss.getLocation();
    const from = { x: at.getX(), y: at.getY() };
    const path = [...between(from, target), target].filter((tile) => tile.x !== from.x || tile.y !== from.y);
    // Capture: it turns to the corner tile it will stop on.
    run.boss.faceTile?.(Shared.loc({ x: target.x, y: target.y, z: 0 }));
    this.step = { name: "eye", at: run.ticks + BURROW.eyeTicks, path, travelled: path.length, trampled: false };
  }

  move() {
    const { Animation } = Shared.core();
    const run = this.run;
    const boss = run.boss;
    const step = this.step;
    // Capture: an orb from where it stands, before this tick's stretch.
    this.orb();
    boss.performAnimation(new Animation(ANIM.MOVE));
    boss.performGraphic(Shared.gfx(GFX.MOVE));
    // Tile by tile along this tick's stretch: rocks under it break, and the player is trampled.
    const player = run.player.getLocation();
    let end = null;
    for (let moved = 0; moved < speed(run.level) && step.path.length > 0; moved++) {
      end = step.path.shift();
      for (let x = end.x; x < end.x + 5; x++) {
        for (let y = end.y; y < end.y + 5; y++) {
          if (run.hazards.breakRockAt(x, y)) Shared.graphicAt(run.player, GFX.RUBBLE, { x, y, z: 0 });
        }
      }
      const under = player.getX() >= end.x && player.getX() < end.x + 5 && player.getY() >= end.y && player.getY() < end.y + 5;
      if (!step.trampled && under) {
        step.trampled = true;
        run.hurt(trample(run.level));
      }
    }
    // Capture: a teleport and an exact_move a tick (delay1 0, delay2 30, facing the way it goes).
    if (end) boss.exactMove(Shared.loc({ x: end.x, y: end.y, z: 0 }));
    if (step.path.length > 0) return;
    // Capture: the tick after it stops it turns once to the player's tile.
    run.attacks.after(1, () => boss.faceTile?.(run.player.getLocation()));
    this.shove();
    if (run.level >= 6) {
      this.step = { name: "slam", at: run.ticks + 1 };
    } else {
      this.nextZoom();
    }
  }

  /** Anyone still under it at the end is pushed out to the nearest free tile. */
  shove() {
    const run = this.run;
    const boss = run.boss;
    if (Shared.distanceTo(boss, run.player.getLocation()) !== 0) return;
    const at = boss.getLocation();
    const player = Shared.tileOf(run.player);
    let best = null;
    for (let x = at.getX() - 1; x <= at.getX() + 5; x++) {
      for (let y = at.getY() - 1; y <= at.getY() + 5; y++) {
        const tile = { x, y, z: 0 };
        if (Shared.distanceTo(boss, tile) !== 1 || !Shared.onFloor(tile) || !Shared.floorFree(run.area, tile)) continue;
        const distance = Math.max(Math.abs(x - player.x), Math.abs(y - player.y));
        if (!best || distance < best.distance) best = { tile, distance };
      }
    }
    if (!best) return;
    run.player.getMovementQueue().reset();
    run.player.moveTo(Shared.loc(best.tile));
  }

  /**
   * Capture (delves 6-8): burrowed, an orb every other tick from its transform while it moves and
   * on its slam tick, with no animation, from its centre at the tick's start.
   */
  orb() {
    const run = this.run;
    if (run.level < 6 || (run.ticks - this.transformedAt) % BURROW.orbEvery !== 1) return;
    const style = run.attacks.pickOrbStyle();
    const lands = Shared.projectile(run.area, Shared.loc({ ...this.centre, z: 0 }), run.player, ORB[style].projectile, BURROW.orbFlight);
    Shared.sound(run.player, Shared.SOUND.ORB_LAUNCH[style]);
    run.attacks.after(lands, () => run.attacks.orbLands(style));
  }

  /** Capture: the tick after it stops, the slam's anim and graphic, both delayed 120 cycles. */
  slam() {
    const { Animation } = Shared.core();
    const run = this.run;
    const boss = run.boss;
    this.orb();
    boss.performAnimation(new Animation(ANIM.SLAM, BURROW.slamDelay));
    boss.performGraphic(Shared.gfx(GFX.SLAM, { delay: BURROW.slamDelay }));
    this.step = { name: "landing", at: run.ticks + BURROW.slamLands, slamAt: run.ticks };
  }

  /**
   * The slam lands: the floor ripples out from its centre to every tile in reach no rock
   * shelters, a player no rock shelters is hit, and every rock in reach no nearer rock shelters
   * breaks the tick after. A rock under its centre stops it all (Wiki).
   */
  slamLands() {
    const run = this.run;
    const centre = this.centre;
    const { slamAt } = this.step;
    const block = run.hazards.rockAt(centre.x, centre.y);
    if (block) {
      run.hazards.removeRock(block);
      this.afterSlam(slamAt);
      return;
    }
    const reach = (tile) => Math.max(Math.abs(tile.x - centre.x), Math.abs(tile.y - centre.y));
    const shelters = (tile) => between(centre, tile).some((on) => run.hazards.rockAt(on.x, on.y));
    for (let x = centre.x - BURROW.slamReach; x <= centre.x + BURROW.slamReach; x++) {
      for (let y = centre.y - BURROW.slamReach; y <= centre.y + BURROW.slamReach; y++) {
        const tile = { x, y, z: 0 };
        if (!Shared.onFloor(tile) || !Shared.floorFree(run.area, tile) || run.hazards.rockAt(x, y) || shelters(tile)) continue;
        Shared.graphicAt(run.player, Shared.randomOf(GFX.FLOOR_SLAM), tile, { delay: Math.max(0, reach(tile) - BURROW.rippleFrom) });
      }
    }
    const broken = run.hazards.rocks.filter((rock) => {
      const at = Shared.tileOf(rock);
      return reach(at) <= BURROW.slamReach && !shelters(at);
    });
    run.attacks.after(1, () => {
      for (const rock of broken) {
        if (!run.hazards.rocks.includes(rock)) continue;
        Shared.graphicAt(run.player, GFX.RUBBLE, Shared.tileOf(rock));
        run.hazards.removeRock(rock);
      }
    });
    if (!shelters(Shared.tileOf(run.player))) run.hurt(Shared.random(...BURROW.slamDamage));
    this.afterSlam(slamAt);
  }

  /** Capture: the next eye 10 ticks after the slam; after the last, it surfaces as the slam lands. */
  afterSlam(slamAt) {
    this.zoomsLeft--;
    if (this.zoomsLeft > 0) {
      this.step = { name: "wait", at: slamAt + BURROW.nextEyeAfterSlam };
      return;
    }
    this.step = { name: "done", at: slamAt + BURROW.surfaceAfterSlam };
    if (this.run.ticks >= this.step.at) this.surface();
  }

  nextZoom() {
    this.zoomsLeft--;
    const run = this.run;
    this.step = this.zoomsLeft > 0 ? { name: "wait", at: run.ticks + BURROW.nextEye } : { name: "done", at: run.ticks + BURROW.surface };
  }

  surface() {
    const { Animation } = Shared.core();
    const run = this.run;
    const boss = run.boss;
    this.step = null;
    this.firesAt = Infinity;
    Shared.emptyChargeBar(boss);
    boss.setNpcTransformationId(-1);
    boss.performAnimation(new Animation(ANIM.EMERGE));
    boss.performGraphic(Shared.gfx(GFX.EMERGE));
    run.attacks.phase = "attacks";
    run.achievements.leftBurrow();
    run.updateHud(true);
    run.attacks.afterBurrow();
  }

  stop() {
    this.step = null;
    this.firesAt = Infinity;
  }
}

module.exports = { BurrowPhase, BURROW, ANIM, GFX, BOUNDS, between, octant, trample, speed, inBounds };
