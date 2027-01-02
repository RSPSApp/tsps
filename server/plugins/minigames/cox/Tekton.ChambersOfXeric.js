"use strict";

/**
 * Tekton's room: he smiths at his anvil until someone comes near, walks to a raider, plants
 * himself and swings; after a while (or with nobody in reach) he goes back to the anvil to
 * repair himself while sparks fly, then comes back enraged.
 *
 * Wiki (Tekton; Chambers of Xeric/Strategies, Tekton):
 * - Immune to Ranged; Magic does a fifth. Immune to binding.
 * - He walks to a player until he reaches them, then stands solid in a combat stance and
 *   attacks the side in front of him and the side to his right. Max hit 52, 59 enraged (78 /
 *   87 in Challenge Mode); attack speed 3. His stats recover 1 per 15 ticks (Mod Ash).
 * - After 10-14 attacks, or nobody in melee range when he looks, he returns to the anvil,
 *   repairing about 1.33% of his health every few ticks while two sparks fly at each player
 *   (3x3, 10-20 damage). Anyone under him as he walks is stomped.
 * - Done repairing he is enraged (higher max hit and defences) for a short while.
 * - Drops: 5 stinkhorn mushrooms, 2 overload (+), a revitalisation (+) and a prayer enhance
 *   (+) (its drop table).
 * rsprox captures (recordings 820 and 3389, full fights; 843 and 3285 in passing):
 * - The room runs a 4-tick pulse. He wakes on it, with someone within 4 tiles of him: 843 woke
 *   at 4, 3389 and 3285 didn't at 5 and 6.
 * - Woken, he plays 7474; 2 ticks later he is walking (7541) and the fire (30021, rotation 0)
 *   shuts the way in. He walks silently (the 2720 in 820 is a League guardian's swing).
 * - A swing hits the side he was already facing, not the way he turns as he starts it; a slash also the side to its
 *   right. It reads where the raider stood as the tick before the splat ended, measured from where he stood as the
 *   swing began (128 of 128 swings of a solo and a group fight). So a raider who keeps moving round him is never hit.
 * - He steps one tile a tick from his south-west tile straight at the raider's, diagonal first.
 * - In reach he plants himself on the same tick: fighting form (7542), stance 7478 (30 client
 *   cycles' delay) and the walk-blocker (30023) on his tile. He swings 3 ticks later (2 when
 *   enraged) and every 3 ticks after: stab 7482 and crush 7484 land the tick after, slash 7483
 *   two ticks after. A raider on his corner does not stop him swinging.
 * - He leaves on his 9th swing the first time and on his 16th after each repair, turning back
 *   to walking and taking the blocker away on that tick; his first step is 2 ticks later. Back
 *   from the anvil he is enraged (7543 / 7544, stance 7488, swings 7493 / 7494 / 7492) until
 *   his 6th swing.
 * - At the anvil he plays 7475 (15 cycles' delay) and turns to 7545 on arriving. Sparks come
 *   on the room's pulse, two at a raider alone and one at each of a group, at their tile: projectile 660, one from each fixed
 *   spot in turn (start 1-27 cycles, end 60 + 5 a tile, angle 20-25, height 0; sound 155 at
 *   the spot, range 8), landing as gfx 659 (0-5 cycles' delay) with sound 156 (range 8) after
 *   end / 30 ticks, rounded down. He heals every 3 ticks, 85 at 8,400 hitpoints (1% + 1), but not on his last.
 *   He stays 12-21 ticks (12, 15, 18 or 21 seen), then rises enraged (7487) and walks 2 ticks
 *   later.
 * - Leaving while still enraged he walks enraged (7543) and steps the next tick. Once, back from
 *   his first repair, he left after 2 swings with the raider in reach: not explained, not done.
 * - Dying: anim 7495; he goes 3 ticks later with "As Tekton is slain by <name>, his supplies
 *   are dropped for all."; on the next pulse the exit crystal shatters and the fire goes.
 * - Defence specials (https://oldschool.runescape.wiki/w/Tekton): the first elder maul or dragon
 *   warhammer special to make contact always lands as a damaging successful hit (only one of
 *   several landing on the same tick); later ones act as normal. One of those that fails to hit still drains 5% of his Defence, and
 *   a Bandos godsword that fails drains 10 levels in its usual order.
 * - Each swing rolls against the defence bonus of its own style, not the best of the three. Wiki
 *   (Tekton): his attack styles are stab, slash and crush. Which animation is which is read from
 *   the animations' names (tekton_attack_stab, tekton_slash, tekton_hammer_crush), not measured.
 * Tiles: his spawn, the fire and the exit crystal 30017 (2x2) are checked for all three versions
 *   against 820 and 3285 (west), 3389 (north), 843 (east). The spark spots are checked only for
 *   the west version (820, the only capture with an anvil visit); the others are unverified.
 * Not on the Wiki (to check against a capture): stomps 1-3; protect from melee letting half
 *   through; "Tekton's anvil protects him from your attacks." and his taking no damage there.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Books = require("./Books.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");
const Achievements = require("./CombatAchievements.ChambersOfXeric");

const FORM = { IDLE: 7540, WALKING: 7541, FIGHTING: 7542, ENRAGED_WALKING: 7543, ENRAGED_FIGHTING: 7544, ANVIL: 7545 };
const OBJECT = { CRYSTAL: 30017, FIRE: 30021, BLOCK: 30023 };
const ANIM = {
  RISE: [7474, 7487], STANCE: [7478, 7488], TO_ANVIL: 7475,
  STAB: [7482, 7493], SLASH: [7483, 7494], CRUSH: [7484, 7492],
};
/**
 * His swings: the animation, the defence bonus it rolls against, after how many ticks it lands, and whether it sweeps
 * round to the side on his right as well as the one in front.
 */
const SWING_STYLES = [
  { anim: ANIM.STAB, bonus: "ATTACK_STAB", lands: 1 },
  { anim: ANIM.SLASH, bonus: "ATTACK_SLASH", lands: 2, sweeps: true },
  { anim: ANIM.CRUSH, bonus: "ATTACK_CRUSH", lands: 1 },
];
const SOUND = { SPARK: 155, SPARK_HIT: 156 };
const SPARK = { PROJECTILE: 660, GFX: 659, MIN: 10, MAX: 20, ALONE: 2, END: 60, END_PER_TILE: 5 };
/** Swings before he goes back to the anvil: the first time, and after each repair. */
const SWINGS = { FIRST: 9, AFTER_REPAIR: 16, ENRAGED: 6 };
const TIMING = { PULSE: 4, RISE: 2, FIRST_SWING: 3, FIRST_SWING_ENRAGED: 2, SWING: 3, LEAVE: 2, LEAVE_ENRAGED: 1, HEAL: 3 };
/** His size in tiles, and how near someone must be on a pulse to wake him. */
const SIZE = 4;
const WAKE_RANGE = 4;
/** Wiki (Tekton): magic does a fifth of its damage. */
const MAGIC_FACTOR = 0.2;
/** Wiki (Tekton): his stats recover 1 per 15 ticks. */
const STAT_RESTORE_TICKS = 15;
/** How long he repairs: 12, 15, 18 or 21 ticks. */
const ANVIL_TICKS = [12, 15, 18, 21];

/** Cache tiles by version. */
const ANVIL_TILES = [{ x: 3279, y: 5298 }, { x: 3307, y: 5294 }, { x: 3341, y: 5298 }];
const CRYSTAL_TILES = [{ x: 3271, y: 5294 }, { x: 3310, y: 5303 }, { x: 3350, y: 5296 }];
const FIRE_TILES = [{ x: 3279, y: 5281 }, { x: 3311, y: 5281 }, { x: 3343, y: 5281 }];
const SAFE_TILES = [{ x: 3280, y: 5280 }, { x: 3312, y: 5280 }, { x: 3344, y: 5280 }];
const SPARK_TILES = [
  [{ x: 3271, y: 5291 }, { x: 3284, y: 5285 }, { x: 3290, y: 5300 }, { x: 3276, y: 5306 }],
  [{ x: 3320, y: 5289 }, { x: 3321, y: 5303 }, { x: 3317, y: 5302 }, { x: 3303, y: 5295 }, { x: 3305, y: 5288 }, { x: 3305, y: 5301 }],
  [{ x: 3350, y: 5289 }, { x: 3334, y: 5288 }, { x: 3335, y: 5302 }, { x: 3343, y: 5304 }, { x: 3350, y: 5303 }],
];
/** Facing south, west, north, east; the side to his right is the next one. */
const FACINGS = ["south", "west", "north", "east"];

/** Wiki (Tekton): specials whose first hit on him always lands, and what a failed one drains. */
const GUARANTEED_SPECIALS = new Set(["dragon_warhammer", "elder_maul"]);
const MISSED_DRAIN = {
  dragon_warhammer: { fraction: 0.05 },
  elder_maul: { fraction: 0.05 },
  bandos_godsword: { levels: 10 },
};
/** Tektons that have taken their guaranteed special, and the attacker each one's roll is for. */
const guaranteedSpent = new WeakSet();
const guaranteedRolls = new WeakMap();

/** rsprox captures: 85 a heal at 8,400 hitpoints. */
function anvilHeal(maxHitpoints) {
  return Math.floor(maxHitpoints / 100) + 1;
}

/** OSRS npc face angles. */
const FACE_ANGLE = { south: 0, west: 512, north: 1024, east: 1536 };

class TektonRoom extends Raid.Room {
  constructor(raid, record) {
    super(raid, record);
    this.state = "idle";
    this.enraged = false;
    this.repaired = false;
    this.pulse = 0;
    this.anvilVisits = 0;
    /** Who has hit him, and who he, his stomps or his sparks have hurt (Blind Spot). */
    this.fought = new Set();
    this.hurt = new Set();
  }

  load() {
    const variant = this.record.variant;
    const anvil = ANVIL_TILES[variant];
    this.tekton = this.spawnNpc(FORM.IDLE, this.tile(anvil.x, anvil.y, SIZE));
    this.tekton?.setStatRestoreTicks(STAT_RESTORE_TICKS);
    // Wiki: "He is also immune to binding effects, should the spell somehow land on him."
    this.tekton?.setFlag?.("combat:unfreezable");
    // He faces whom he walks to from any distance.
    this.tekton?.setFlag?.("interaction:keep");
    Shared.ownWalk(this.tekton);
    this.home = this.tekton?.getLocation().clone();
    this.safeTile = this.tile(SAFE_TILES[variant].x, SAFE_TILES[variant].y);
    this.sparkTiles = SPARK_TILES[variant].map((spot) => this.tile(spot.x, spot.y));
    this.blockExit(CRYSTAL_TILES, OBJECT.CRYSTAL);
  }

  alive() {
    return this.tekton?.isRegistered() && this.tekton.getHitpoints() > 0;
  }

  form(normal, enraged) {
    this.tekton.setNpcTransformationId(this.enraged ? enraged : normal);
  }

  anim(pair, delay = 0) {
    const { Animation } = Shared.core();
    const id = Array.isArray(pair) ? pair[this.enraged ? 1 : 0] : pair;
    this.tekton.performAnimation(new Animation(id, delay));
  }

  /** Raiders in reach of a melee swing: beside him, not under him nor on a corner. */
  reachable() {
    const npc = this.tekton;
    return this.raiders().filter((player) => {
      if (player.getHitpoints() <= 0) return false;
      return Shared.besideFootprint(npc, player.getLocation());
    });
  }

  /** Anyone on the ring of tiles round him, corners too. */
  someoneNear() {
    const at = this.tekton.getLocation();
    return this.raiders().some((player) => {
      const x = player.getLocation().getX() - at.getX();
      const y = player.getLocation().getY() - at.getY();
      return player.getHitpoints() > 0 && x >= -1 && x <= SIZE && y >= -1 && y <= SIZE && !this.under(player.getLocation());
    });
  }

  tick() {
    this.pulse++;
    if (this.state === "dead") return this.finish();
    if (!this.alive()) return undefined;
    if (this.tekton.getMovementQueue().isMovings()) this.stomp();
    switch (this.state) {
      case "idle": return this.watch();
      case "rising": return this.rise();
      case "engaging": return this.approach();
      case "fighting": return this.fight();
      case "returning": return this.returnHome();
      case "anvil": return this.smith();
      default: return undefined;
    }
  }

  /** Anyone within 4 tiles of him on a pulse wakes him. */
  watch() {
    if (this.pulse % TIMING.PULSE !== 0) return;
    const at = this.tekton.getLocation();
    const size = this.tekton.getSize();
    const near = this.raiders().some((player) => {
      const x = player.getLocation().getX();
      const y = player.getLocation().getY();
      return x >= at.getX() - WAKE_RANGE && x < at.getX() + size + WAKE_RANGE && y >= at.getY() - WAKE_RANGE && y < at.getY() + size + WAKE_RANGE;
    });
    if (near) this.wake();
  }

  /** He rises (7474, or 7487 back from the anvil) and walks 2 ticks later. */
  wake() {
    this.state = "rising";
    this.wait = TIMING.RISE;
    this.anim(ANIM.RISE);
  }

  rise() {
    if (--this.wait > 0) return;
    this.form(FORM.WALKING, FORM.ENRAGED_WALKING);
    if (!this.fire) {
      const spot = FIRE_TILES[this.record.variant];
      const { GameObject, ObjectManager } = Shared.core();
      this.fire = new GameObject(OBJECT.FIRE, this.tile(spot.x, spot.y, 2), 10, 0, this.map);
      ObjectManager.register(this.fire, true);
    }
    this.state = "engaging";
    this.target = null;
    this.approach();
  }

  /** In the doorway, behind the fire: he neither goes for them (his straight walk would cross it) nor sparks at them. */
  beyondFire(player) {
    return player.getLocation().getDistance(this.safeTile) <= 1;
  }

  /** Picks a raider on his side of the fire and walks to them; in reach, plants himself; with none, back to the anvil. */
  approach() {
    if (!this.target || !this.raid.players.has(this.target) || this.raid.roomAt(this.target.getLocation()) !== this || this.beyondFire(this.target)) {
      const raiders = this.raiders().filter((player) => player.getHitpoints() > 0 && !this.beyondFire(player));
      if (raiders.length === 0) return this.retreat();
      this.target = Shared.randomOf(raiders);
    }
    // rsprox 820: walking he faces the raider; planted, one of the four ways (face angle).
    this.tekton.setFaceAngle(null);
    this.tekton.setMobileInteraction(this.target);
    if (this.reachable().includes(this.target)) return this.plant();
    return this.stepTowards(this.target);
  }

  /**
   * One tile a tick from his south-west tile straight at the raider's (diagonal first), planting on the tick the step
   * brings him beside them. The room ticks before anyone moves, so both are read as the last tick left them.
   */
  stepTowards(target) {
    const at = this.tekton.getLocation();
    const to = target.getLocation();
    // Someone under him: a route that ends beside them (not seen on a capture; straight steps would never get him there).
    if (this.under(to)) {
      if (!this.tekton.getMovementQueue().isMovings()) Shared.core().PathFinder.calculateEntityRoute(this.tekton, target);
      return undefined;
    }
    const next = at.transform(Math.sign(to.getX() - at.getX()), Math.sign(to.getY() - at.getY()));
    Shared.walkStraight(this.tekton, next);
    if (Shared.besideFootprint({ getLocation: () => next }, to, SIZE)) this.plant(next);
    return undefined;
  }

  /** Fighting form, stance and the blocker on one tick; the first swing 3 ticks on (2 enraged). */
  plant(at = this.tekton.getLocation()) {
    if (at.equals(this.tekton.getLocation())) this.tekton.getMovementQueue().reset();
    this.state = "fighting";
    this.swings = 0;
    this.swingLimit = this.repaired ? SWINGS.AFTER_REPAIR : SWINGS.FIRST;
    this.wait = this.enraged ? TIMING.FIRST_SWING_ENRAGED : TIMING.FIRST_SWING;
    this.form(FORM.FIGHTING, FORM.ENRAGED_FIGHTING);
    this.anim(ANIM.STANCE, 30);
    this.turn(this.facingTowards(this.target.getLocation(), at));
    this.standSolid(at);
  }

  under(location, at = this.tekton.getLocation()) {
    const x = location.getX() - at.getX();
    const y = location.getY() - at.getY();
    return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
  }

  /** On the tick he plants himself, a raider at his edge and all (820 t2790); one further in walks out first, or it shuts them in (ours). */
  standSolid(at = this.tekton.getLocation()) {
    if (this.block) return;
    const { RegionManager } = Shared.core();
    const shutIn = (from) => this.under(from, at) && ![[-1, 0], [1, 0], [0, -1], [0, 1]].some(([x, y]) => {
      const next = from.transform(x, y);
      return !this.under(next, at) && RegionManager.canMovestart(from, next, 1, 1, this.map);
    });
    if (!this.raiders().some((player) => shutIn(player.getLocation()))) this.solid(true, at);
  }

  /** A solid block where he stands while fighting (no walking under him). */
  solid(on, at = this.tekton.getLocation()) {
    const { GameObject, ObjectManager } = Shared.core();
    if (on && !this.block) {
      this.block = new GameObject(OBJECT.BLOCK, at.clone(), 10, 0, this.map);
      ObjectManager.register(this.block, true);
    } else if (!on && this.block) {
      ObjectManager.deregister(this.block, true);
      this.block = null;
    }
  }

  fight() {
    this.standSolid();
    if (--this.wait > 0) return undefined;
    const reachable = this.reachable();
    // On his corner you can't be hit from there, but he still swings (2 of 2 in one solo recording).
    if (reachable.length === 0 && !this.someoneNear()) return this.retreat();
    if (reachable.length > 0 && !reachable.includes(this.target)) this.target = Shared.randomOf(reachable);
    const style = SWING_STYLES[Shared.random(0, 2)];
    this.anim(style.anim);
    const towards = this.facingTowards(this.target.getLocation(), undefined, this.facing);
    const struck = this.facing ?? towards;
    this.turn(towards);
    const at = this.tekton.getLocation().clone();
    Shared.later(this.raid, style.lands, () => this.swing(struck, style, at));
    this.swings++;
    this.wait = TIMING.SWING;
    if (this.enraged && this.swings === SWINGS.ENRAGED) this.calmDown();
    if (this.swings >= this.swingLimit) this.retreat();
    return undefined;
  }

  calmDown() {
    this.enraged = false;
    this.tekton.setNpcTransformationId(FORM.FIGHTING);
    Monsters.restat(this.tekton, FORM.FIGHTING, this.raid.scaling);
  }

  turn(facing) {
    this.facing = facing;
    this.tekton.setMobileInteraction(null);
    this.tekton.setFaceAngle(FACE_ANGLE[facing], false);
  }

  /** The side they are on; on his corner he keeps the way he faces (6 of 6 in three solo captures). */
  facingTowards(location, at = this.tekton.getLocation(), before = null) {
    const size = this.tekton.getSize();
    const dx = location.getX() - (at.getX() + (size - 1) / 2);
    const dy = location.getY() - (at.getY() + (size - 1) / 2);
    if (before && Math.abs(dx) === Math.abs(dy)) return before;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "east" : "west";
    return dy > 0 ? "north" : "south";
  }

  /**
   * The swing lands on the side he faced when it began (a slash: and the side to its right), measured from where he
   * stood then, as he may be walking off by now. Never a corner.
   */
  swing(facing, style, at) {
    if (!this.alive()) return;
    const sides = style.sweeps ? [facing, FACINGS[(FACINGS.indexOf(facing) + 1) % 4]] : [facing];
    const npc = this.tekton;
    const maxHit = npc.getDefinition().getMaxHit();
    for (const player of this.raiders()) {
      const x = player.getLocation().getX() - at.getX();
      const y = player.getLocation().getY() - at.getY();
      const inX = x >= 0 && x < SIZE;
      const inY = y >= 0 && y < SIZE;
      const side = inX && y === -1 ? "south" : inX && y === SIZE ? "north" : inY && x === -1 ? "west" : inY && x === SIZE ? "east" : null;
      if (!sides.includes(side) || player.getHitpoints() <= 0) continue;
      swinging = { npc, bonus: style.bonus };
      const hit = Shared.strike(npc, player, "melee", maxHit, 0, { prayerMultiplier: 0.5 });
      swinging = null;
      if (hit.getTotalDamage() > 0) this.hurt.add(player);
    }
  }

  /** Raiders under him as he walks take 1-3. */
  stomp() {
    for (const player of this.raiders()) {
      if (!this.under(player.getLocation())) continue;
      if (Shared.bossHit(player, Shared.random(1, 3)) > 0) this.hurt.add(player);
    }
  }

  /** Back to the anvil: walking again, the blocker gone, on the tick of his last swing. */
  retreat() {
    this.state = "returning";
    this.wait = this.enraged ? TIMING.LEAVE_ENRAGED : TIMING.LEAVE;
    this.solid(false);
    this.tekton.setFaceAngle(null);
    this.tekton.setMobileInteraction(null);
    this.form(FORM.WALKING, FORM.ENRAGED_WALKING);
    this.enraged = false;
  }

  /** Straight to his anvil, which he turns to the tick after he gets there (820 t2666-2680). */
  returnHome() {
    if (this.wait > 0 && --this.wait > 0) return;
    if (!this.tekton.getLocation().equals(this.home)) {
      if (!this.tekton.getMovementQueue().isMovings()) Shared.walkStraight(this.tekton, this.home);
      return;
    }
    this.state = "anvil";
    this.anvilVisits++;
    Monsters.restat(this.tekton, FORM.FIGHTING, this.raid.scaling);
    this.anim(ANIM.TO_ANVIL, 15);
    this.tekton.setNpcTransformationId(FORM.ANVIL);
    this.anvilTicks = 0;
    this.anvilFor = Shared.randomOf(ANVIL_TICKS);
  }

  smith() {
    const tick = ++this.anvilTicks;
    const targets = this.raiders().filter((player) => !this.beyondFire(player));
    if (targets.length === 0) {
      this.state = "idle";
      this.tekton.setNpcTransformationId(FORM.IDLE);
      return;
    }
    if (this.pulse % TIMING.PULSE === 0) {
      let spark = 0;
      // Two at a raider alone, one each in a group (a solo fight and one of four raiders; in between is assumed).
      const each = targets.length === 1 ? SPARK.ALONE : 1;
      for (const player of targets) for (let i = 0; i < each; i++) this.spark(player, this.sparkTiles[spark++ % this.sparkTiles.length]);
    }
    if (tick >= this.anvilFor) {
      this.enraged = true;
      this.repaired = true;
      Monsters.restat(this.tekton, FORM.ENRAGED_FIGHTING, this.raid.scaling);
      this.wake();
    } else if (tick % TIMING.HEAL === 0) Shared.healSplat(this.tekton, anvilHeal(this.tekton.getMaxHitpoints()));
  }

  /** One spark from a spot at where the raider stands (30 of 30 sparks of one solo recording); it burns the tiles round it. */
  spark(player, from) {
    const { Location, Projectile } = Shared.core();
    const at = player.getLocation();
    const to = at.clone();
    const start = Shared.random(1, 27);
    const end = SPARK.END + SPARK.END_PER_TILE * from.getDistance(to);
    new Projectile(from, to, null, SPARK.PROJECTILE, start, end, 0, 0, this.map)
      .withAngle(Shared.random(20, 25))
      .withProgress(0)
      .sendProjectile();
    Shared.areaSound(this.raiders(), SOUND.SPARK, from, { delay: start, range: 8 });
    // The spark burns on the tick it lands, not the one before (#1862).
    // rsprox: 3 ticks for flights of 105-115 cycles, so rounded down.
    const landsIn = Shared.landingTicks(end);
    const delay = Shared.random(0, 5);
    Shared.later(this.raid, landsIn, () => {
      if (!this.alive()) return;
      Shared.graphicAt(this.raiders(), SPARK.GFX, to, { delay });
      Shared.areaSound(this.raiders(), SOUND.SPARK_HIT, to, { delay, range: 8 });
      for (const raider of this.raiders()) {
        if (raider.getLocation().getDistance(to) > 1) continue;
        this.hurt.add(raider);
        Shared.bossHit(raider, Shared.random(SPARK.MIN, SPARK.MAX));
      }
    });
  }

  /** Wiki: immune to Ranged, a fifth from Magic; nothing while he repairs at the anvil. */
  modifyHit(npc, hit) {
    if (npc !== this.tekton) return;
    const { CombatType } = Shared.core();
    const type = hit.getCombatType?.();
    const fighter = hit.getAttacker?.();
    if (fighter?.isPlayer?.()) this.fought.add(fighter.getAsPlayer());
    const factor = type === CombatType.MAGIC && !hit.rolledResistance ? MAGIC_FACTOR : 1;
    if (hit.getBlockedDamage() !== undefined && npc.getNpcTransformationId() === FORM.ANVIL && fighter?.isPlayer?.()) {
      fighter.getAsPlayer().sendMessage("Tekton's anvil protects him from your attacks.");
    }
    if (factor === 1) return;
    hit.multiplyRolls(factor);
  }

  /** Ranged never hurts him, burns included (Wiki: Burn), and nothing does at his anvil. */
  immune(npc, hit) {
    if (npc !== this.tekton) return false;
    return npc.getNpcTransformationId() === FORM.ANVIL || hit.getCombatType?.() === Shared.core().CombatType.RANGED;
  }

  /** Only at his anvil; that one hurts him as he fights is ours (239/930011 t1020 has one land as he dies, a 0). */
  blocksRebounds(npc) {
    return npc === this.tekton && npc.getNpcTransformationId() === FORM.ANVIL;
  }

  /** Magic's fifth, on the rolled hitsplats (Room.resistance). */
  resistance(npc, hit) {
    return npc === this.tekton && hit.getCombatType?.() === Shared.core().CombatType.MAGIC ? MAGIC_FACTOR : 1;
  }

  /** He is gone: the supplies' message and the room's Combat Achievements. */
  onNpcDeath(npc, killer) {
    if (npc !== this.tekton) return;
    this.state = "dead";
    this.solid(false);
    Books.leaveBossBook(this, Books.BOOKS.TEKTON, npc, 1);
    if (killer) {
      for (const player of this.raid.players) Shared.raidMessage(player, `As Tekton is slain by ${Shared.displayName(killer)}, his supplies are dropped for all.`);
    }
    const raiders = this.raiders();
    // Combat Achievements: "before he returns to his anvil for a second time"; 3285 finished it with no visit.
    if (this.anvilVisits < 2) Achievements.complete(raiders, "Anvil No More");
    Achievements.complete(raiders.filter((player) => this.fought.has(player) && !this.hurt.has(player)), "Blind Spot");
  }

  /** The pulse after he goes: the exit crystal shatters and the fire goes. */
  finish() {
    if (this.pulse % TIMING.PULSE !== 0) return;
    this.state = "done";
    this.clearExit();
    if (this.fire) Shared.core().ObjectManager.deregister(this.fire, true);
    this.fire = null;
  }
}

Raid.registerRoom("TEKTON", TektonRoom);

/** His attacks are the room's; the core combat only keeps him targeting. */
function tektonCombat(api) {
  const { CombatMethod, CombatType } = api.core;
  return class TektonCombat extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    canAttack() {
      return false;
    }

    hits() {
      return [];
    }
  };
}

/** The swing whose hits are being rolled; the rolls are made at once, inside the strike. */
let swinging = null;

/** A swing rolls against the raider's defence bonus for its own style; core takes the best of his three. */
function swingDefence(roll) {
  if (!swinging || roll.attacker !== swinging.npc) return;
  const { AccuracyFormulasDpsCalc, BonusManager } = Shared.core();
  roll.defenceRoll = AccuracyFormulasDpsCalc.defenseMeleeRoll(roll.target, BonusManager[swinging.bonus]);
}

/** The fire at the way in: crossing it puts you on its other side. */
function crossFire(event) {
  const room = Raid.raidOf(event.player)?.roomAt(event.player.getLocation());
  if (!(room instanceof TektonRoom)) return false;
  Shared.crossFire(event.player, event.object);
  return true;
}

function isTekton(mobile) {
  return mobile?.isNpc?.() === true && Monsters.ID.TEKTON.has(mobile.getId());
}

function activeSpecialId(attacker) {
  if (attacker?.isPlayer?.() !== true) return null;
  const player = attacker.getAsPlayer();
  return player.isSpecialActivated() ? player.getCombatSpecial()?.getId() ?? null : null;
}

/** The first elder maul or dragon warhammer special on him is accurate; the damage roll follows. */
function guaranteeFirstSpecial(roll) {
  if (!isTekton(roll.target) || guaranteedSpent.has(roll.target)) return;
  if (!GUARANTEED_SPECIALS.has(activeSpecialId(roll.attacker))) return;
  guaranteedSpent.add(roll.target);
  guaranteedRolls.set(roll.attacker, roll.target);
  roll.forceAccurate = true;
}

/** ...and damaging: a rolled 0 becomes a 1. */
function landGuaranteedSpecial(event) {
  if (guaranteedRolls.get(event.attacker) !== event.target) return;
  guaranteedRolls.delete(event.attacker);
  event.accurate = true;
  if (event.damage.getDamage() < 1) event.damage.setDamage(1);
}

function missedDrain(event) {
  if (isTekton(event.hit.getTarget())) Object.assign(event, MISSED_DRAIN[event.specialId]);
}

module.exports = function registerCoxTekton(api) {
  Shared.bind(api);
  api.registerNpcCombatMethodProvider(Object.values(FORM), tektonCombat(api));
  Shared.onObjectIds(api, [OBJECT.FIRE], crossFire);
  api.onCombatHitRoll(guaranteeFirstSpecial);
  api.onCombatHitDamage(landGuaranteedSpecial);
  api.onCustomEvent("combat-special:missed-drain", missedDrain);
  api.onCustomEvent("combat:defence-roll", swingDefence);
};

Object.assign(module.exports, { TektonRoom, anvilHeal, SWINGS, SWING_STYLES, guaranteeFirstSpecial, landGuaranteedSpecial, missedDrain, FORM, OBJECT, SPARK, SAFE_TILES, ANVIL_TILES });
