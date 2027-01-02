"use strict";

/**
 * Vasa Nistirio's room: a pile of rocks that wakes when approached, teleports the party for a
 * blast, then walks to one of four glowing crystals to siphon it while throwing boulders.
 *
 * Wiki (Vasa Nistirio; Glowing crystal):
 * - Waking, he raises a magical fire at the way in and opens with his special: everyone in the
 *   arena is teleported, split evenly between beside him (always, solo) and the walls; those
 *   beside him are stunned and can't pray. He can't be hurt while charging. The blast deals the
 *   total of the hitpoints of those beside him (each one's hitpoints - 5), shared among everyone
 *   then next to him; those who ran in with Protect from Magic take nothing. A raider still
 *   outside the fire is left alone (a solo capture, one time).
 * - Boulders: a ranged attack on everyone within 8 tiles but not under him; standing under him
 *   is stomped (up to 8 a tick).
 * - After the special he picks a crystal and walks to it, stopping beside it on the side of the
 *   next corner clockwise; there he can't be hurt, siphoning 1%
 *   every 2 ticks and restoring Defence by 10% + 1. The first time he reaches one, a 66-67 tick
 *   timer starts, running only while a crystal is active; at zero he leaves it for the centre
 *   and his special, healing all he siphoned. Disabling the crystal first loses the healing.
 * - The crystals are immune to Ranged and take a third from Magic. Stats recover 1 per 10 ticks
 *   on him, 1 per 9 on the crystals (Mod Ash).
 * - Strategies: Protect from Melee when running through him.
 * rsprox captures (recordings 820, a whole fight with five specials; 843, 3282, 3285, 3389):
 * - The room runs a 4-tick pulse, and he wakes, lights crystals and raises the fire on it.
 * - Woken: 7408 with sounds 1724 and 1595 (range 15); the fire 4 ticks later; 7409 and the
 *   walking form (7566) the tick after. Each special starts with 7409: 3 ticks later the
 *   party is teleported (those beside him 3 tiles from his centre: gfx 245, sound 2727; the far
 *   half 10 away); trying to pray then gets "Vasa Nistirio has blocked your use of prayers."
 *   with sound 2673, seen as late as 15 ticks after 7409. 8 ticks after 7409 he explodes
 *   (7410, sound 1781) with eight projectiles 1327 (8 client cycles apart, to 125, heights 420
 *   to 10; anticlockwise from his south-west on any turn of the room) landing 4 ticks later as
 *   gfx 1328 round him (3 cycles apart; sound 3428) with the blast. A tick on he throws, and
 *   on the first pulse from 12 ticks after 7409 he lights his next crystal and walks to it.
 * - Outside his special and the crystal, walking or standing: sound 3834 twice a tick (range 12)
 *   and boulders every 3 ticks on one clock from a tick after the blast, one per raider: projectile 1329 (0, 5, 10 cycles to 90, angle 5, heights 150 to 10; sound
 *   781 looped once per boulder) landing 2 ticks later as gfx 1330 with sound 1021.
 * - At the crystal: 7412 and the healing form (7567) 2 ticks after his last step, sound 2885 every 2 ticks;
 *   from the tick after, a siphon hitsplat (type 11) of 1% every 2 ticks, changing nothing.
 *   66-67 ticks later 7414 and walking again with one heal hitsplat of what he took back, the
 *   crystal gone on the next pulse. A crystal felled: it goes
 *   the tick after, 7414 the tick after that, nothing healed (3389), and the next is lit 19 ticks on.
 * - Dying: 7415; he goes 3 ticks later with "As Vasa Nistirio is slain by <name>, supplies are
 *   dropped for all."; on the next pulse his crystal goes, the exit crystals shatter and the
 *   fire goes (0 to 3 ticks on, seven captures).
 * Tiles: the four crystals (4x4), the centre (5x5), the fire (rotation 0) and the exit crystals
 *   (rotations 0 and 1) are checked for the west version (843, 3282) and the north one (820 for
 *   the crystals and centre, 3285, 3389), all with the room entered from the west or east. No
 *   capture has the east version, or a room entered from the south or north.
 * Ours: the boulder base (21), the lowest that allows the 40 a raider takes at 820 t2241 by our scaling (its Tekton's
 *   8,400 hitpoints are ours at a scale of 54 or 55; 20 gives 39 there).
 * Not on the Wiki (to check against a capture): the boulders' 3x3; the far half's
 *   tiles beyond the one distance seen; "The crystal is currently invulerable to damage."; how
 *   long prayers stay blocked past 15 ticks.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Books = require("./Books.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");
const Achievements = require("./CombatAchievements.ChambersOfXeric");
const { blockNow } = require("../../combat/effects/DinhsBulwark.EquipmentEffects");

const NPC = { ROCKS: 7565, VASA: 7566, SIPHONING: 7567, CRYSTAL: 7568 };
const OBJECT = { LIT: 29774, DARK: 29775, EXIT: 30016, FIRE: 30019 };
const ANIM = { RISE: 7408, SWIRL: 7409, EXPLODE: 7410, SIPHON: 7412, SIPHONED: 7414 };
const GFX = { STUNNED: 245, FALLING: 1327, EXPLOSION: 1328, BOULDER: 1329, BOULDER_HIT: 1330 };
const SOUND = {
  WAKE: 1724, WAKE_2: 1595, STUNNED: 2727, PRAYERS: 2673, EXPLODE: 1781, BLAST: 3428,
  STEP: 3834, BOULDER: 781, BOULDER_HIT: 1021, SIPHON: 2885,
};
/** Ticks from 7409: the teleport, the explosion, its landing; after AIM he throws again and waits for a pulse. */
const SPECIAL = { TELEPORT: 3, EXPLODE: 8, BLAST: 12, AIM: 12 };
const WAKE = { FIRE: 4, SWIRL: 5 };
const PULSE = 4;
/**
 * A crystal broken under him restarts his pulse from 7414, 3 ticks before the next, and he lights another 19 ticks
 * after it (9 of 9 in four captures); what follows his death is on that beat too (3285, 3389 and two solo ones).
 */
const BROKEN = { TO_PULSE: 3, LIGHT: 19 };
const BOULDER_EVERY = 3;
const CRYSTAL_TIMER = [66, 67];
const LEAVE_TICKS = 2;
const BOULDER_BASE = 21;
/** From the teleport: 3389 still refused a prayer 15 ticks after 7409. */
const PRAYER_BLOCK_TICKS = 13;
const SIPHON_HITSPLAT = 11;
const STOMP_MAX = 8;
const SIZE = { VASA: 5, CRYSTAL: 4 };
/** Wiki: how many ticks a stat takes to recover 1. */
const STAT_RESTORE_TICKS = { VASA: 10, CRYSTAL: 9 };
/** From his centre: those beside him, and those by the walls. */
const NEAR_RANGE = 3;
const FAR_RANGE = [10, 14];

/** Cache tiles by version. */
const CRYSTAL_TILES = [
  [{ x: 3270, y: 5285 }, { x: 3270, y: 5303 }, { x: 3287, y: 5303 }, { x: 3287, y: 5285 }],
  [{ x: 3301, y: 5285 }, { x: 3301, y: 5302 }, { x: 3319, y: 5302 }, { x: 3319, y: 5285 }],
  [{ x: 3333, y: 5285 }, { x: 3333, y: 5303 }, { x: 3350, y: 5303 }, { x: 3350, y: 5285 }],
];
/**
 * Where he stands at a crystal, from its south-west tile, by which way it lies from the middle: beside it on the side
 * of the next corner clockwise (rsprox captures: 7 of 9 walks end on it, 2 a tile short of it, where walls are).
 */
const STAND = { NORTH_WEST: [4, 0], NORTH_EAST: [0, -5], SOUTH_EAST: [-5, -1], SOUTH_WEST: [-1, 4] };
/** Each corner's rotation on the cache's map (SW, NW, NE, SE), turned with the room. */
const CRYSTAL_TURNS = [1, 2, 0, 3];
/** Rotations 0 and 1 in this order, whatever the room's turn. */
const EXIT_TILES = [[{ x: 3268, y: 5295 }, { x: 3268, y: 5296 }], [{ x: 3311, y: 5307 }, { x: 3312, y: 5307 }], [{ x: 3355, y: 5295 }, { x: 3355, y: 5296 }]];
const FIRE_TILES = [{ x: 3279, y: 5281 }, { x: 3311, y: 5281 }, { x: 3343, y: 5281 }];
const CENTRE_TILES = [{ x: 3278, y: 5293 }, { x: 3309, y: 5294 }, { x: 3341, y: 5294 }];

/** From its lighting until it is removed, a couple of ticks after Vasa has left it. */
function isCrystal(npc) {
  return Number.isInteger(npc.__coxCrystal);
}

class VasaRoom extends Raid.Room {
  constructor(raid, record) {
    super(raid, record);
    this.state = "asleep";
    this.crystals = [null, null, null, null];
    this.crystalObjects = [];
    this.exits = [];
    this.timer = null;
    this.pulse = 0;
    this.teleports = 0;
  }

  load() {
    const variant = this.record.variant;
    const { GameObject, ObjectManager } = Shared.core();
    this.crystalTiles = CRYSTAL_TILES[variant].map((spot) => this.tile(spot.x, spot.y, SIZE.CRYSTAL));
    this.crystalObjects = this.crystalTiles.map((tile, index) => {
      const object = new GameObject(OBJECT.DARK, tile, 10, (CRYSTAL_TURNS[index] + this.record.rotation) & 3, this.map);
      ObjectManager.register(object, true);
      return object;
    });
    this.home = this.tile(CENTRE_TILES[variant].x, CENTRE_TILES[variant].y, SIZE.VASA);
    this.vasa = this.spawnNpc(NPC.ROCKS, this.home.clone());
    this.vasa?.setStatRestoreTicks(STAT_RESTORE_TICKS.VASA);
    Shared.ownWalk(this.vasa);
    this.exits = EXIT_TILES[variant].map((spot, index) => {
      const object = new GameObject(OBJECT.EXIT, this.tile(spot.x, spot.y), 10, index, this.map);
      ObjectManager.register(object, true);
      return object;
    });
  }

  alive() {
    return this.vasa?.isRegistered() && this.vasa.getHitpoints() > 0;
  }

  centre() {
    const at = this.vasa.getLocation();
    const { Location } = Shared.core();
    return new Location(at.getX() + 2, at.getY() + 2, at.getZ());
  }

  under(player) {
    const at = this.vasa.getLocation();
    const x = player.getLocation().getX() - at.getX();
    const y = player.getLocation().getY() - at.getY();
    return x >= 0 && x < 5 && y >= 0 && y < 5;
  }

  tick() {
    this.pulse++;
    if (!this.alive()) return;
    if (this.state !== "asleep" && this.state !== "waking") {
      // Wiki: up to 8 a tick; Strategies: Protect from Melee when running through him.
      for (const player of this.raiders()) if (this.under(player) && !Shared.isProtected(player, "melee")) Shared.bossHit(player, Shared.random(1, STOMP_MAX));
    }
    switch (this.state) {
      case "asleep": return this.watch();
      case "waking": return this.wake();
      case "aiming": return this.aiming();
      case "walking": return this.walking();
      case "siphoning": return this.siphon();
      case "returning": return this.returning();
      default: return undefined;
    }
  }

  watch() {
    if (this.pulse % PULSE !== 0) return;
    if (!this.raiders().some((player) => player.getLocation().getDistance(this.centre()) <= 7)) return;
    this.state = "waking";
    this.stage = 0;
    // On the pulse itself: his first crystal is then lit 15 ticks after 7409 (7 of 7 captures).
    this.wake();
  }

  /** 7408 and its sounds; the fire 4 ticks later; 7409 and the walking form, his special. */
  wake() {
    const stage = this.stage++;
    if (stage === 0) {
      Shared.animate(this.vasa, ANIM.RISE);
      Shared.areaSound(this.raiders(), SOUND.WAKE, this.centre(), { range: 15 });
      Shared.areaSound(this.raiders(), SOUND.WAKE_2, this.centre(), { delay: 15, range: 15 });
    } else if (stage === WAKE.FIRE) {
      const spot = FIRE_TILES[this.record.variant];
      const { GameObject, ObjectManager } = Shared.core();
      this.fire = new GameObject(OBJECT.FIRE, this.tile(spot.x, spot.y, 2), 10, 0, this.map);
      ObjectManager.register(this.fire, true);
    } else if (stage === WAKE.SWIRL) {
      this.vasa.setNpcTransformationId(NPC.VASA);
      this.special();
    }
  }

  /** 7409; the teleport 3 ticks on, the explosion at 8, the blast at 12, then the next crystal. */
  special() {
    this.state = "special";
    this.boulderFrom = null;
    Shared.animate(this.vasa, ANIM.SWIRL);
    Shared.later(this.raid, SPECIAL.TELEPORT, () => this.teleport());
    Shared.later(this.raid, SPECIAL.EXPLODE, () => {
      if (!this.alive()) return;
      Shared.animate(this.vasa, ANIM.EXPLODE);
      Shared.areaSound(this.raiders(), SOUND.EXPLODE, this.centre(), { range: 15 });
      const { Projectile } = Shared.core();
      this.ring().forEach((tile, index) => {
        new Projectile(this.centre(), tile, null, GFX.FALLING, index * 8, 125, 105, 2, this.map)
          .withAngle(0)
          .withProgress(30)
          .sendProjectile();
      });
    });
    Shared.later(this.raid, SPECIAL.BLAST, () => this.explode());
    Shared.later(this.raid, SPECIAL.AIM, () => {
      if (!this.alive()) return;
      this.state = "aiming";
    });
  }

  /** Throwing from the centre until a pulse lights his next crystal. */
  aiming() {
    this.boulders();
    if (this.pulse % PULSE === 0) this.chooseCrystal();
  }

  /** Half the party beside him, stunned and without prayers; the rest by the walls. */
  teleport() {
    if (!this.alive()) return;
    const raiders = Shared.shuffle(this.raiders().filter((player) => player.getHitpoints() > 0 && !this.beyondFire(player)));
    this.near = [];
    this.far = [];
    this.blast = 0;
    this.teleports++;
    if (raiders.length === 0) return;
    this.near.push(raiders.shift());
    for (const player of raiders) (this.far.length < this.near.length ? this.far : this.near).push(player);
    const { CombatFactory, PrayerHandler } = Shared.core();
    const middle = this.centre();
    const arena = this.arena(middle);
    for (const player of this.far) player.moveTo(this.tileAround(arena, middle, FAR_RANGE[0], FAR_RANGE[1]));
    for (const player of this.near) {
      player.moveTo(this.tileAround(arena, middle, NEAR_RANGE, NEAR_RANGE));
      CombatFactory.stun(player, 6, true);
      PrayerHandler.deactivatePrayers(player);
      this.raid.stateOf(player).noPrayerUntil = this.raid.ticks + PRAYER_BLOCK_TICKS;
      player.performGraphic(Shared.gfx(GFX.STUNNED, { height: 124 }));
      Shared.sound(player, SOUND.STUNNED);
      this.blast += Math.max(0, player.getHitpoints() - 5);
    }
  }

  /** Still in the way in: the far side of the fire from the middle. */
  beyondFire(player) {
    if (!this.fire) return false;
    const middle = this.centre();
    const fire = this.fire.getLocation();
    const at = player.getLocation();
    const dx = fire.getX() - middle.getX();
    const dy = fire.getY() - middle.getY();
    // The fire is 2 tiles wide and deep from its south-west tile.
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? at.getX() > fire.getX() + 1 : at.getX() < fire.getX();
    return dy > 0 ? at.getY() > fire.getY() + 1 : at.getY() < fire.getY();
  }

  /** The eight tiles around him the blast falls on, in the order it lands (843, 820, 3285 alike). */
  ring() {
    const { Location } = Shared.core();
    const at = this.vasa.getLocation();
    const order = [[-1, -1], [-1, 2], [-1, 5], [2, 5], [5, 5], [5, 2], [5, -1], [2, -1]];
    return order.map(([x, y]) => new Location(at.getX() + x, at.getY() + y, at.getZ()));
  }

  explode() {
    if (!this.alive()) return;
    const middle = this.centre();
    const viewers = this.raiders();
    this.ring().forEach((tile, index) => Shared.graphicAt(viewers, GFX.EXPLOSION, tile, { delay: index * 3 }));
    Shared.areaSound(viewers, SOUND.BLAST, middle, { delay: 5, range: 15 });
    const far = this.far ?? [];
    const close = viewers.filter((player) => player.getLocation().getDistance(middle) <= 4);
    // The blast is shared between everyone caught in it.
    if (close.length > 0 && this.blast > 0) {
      const damage = Math.floor(this.blast / close.length);
      for (const player of close) {
        if (far.includes(player) && Shared.isProtected(player, "magic")) continue;
        this.blastHit(player, damage);
      }
    }
  }

  /** His own hit, not an attack's: it asks for the rebounds itself (Wiki: "use Vengeance to rebound large amounts of damage back"). */
  blastHit(player, damage) {
    const { CombatFactory, HitDamage, HitMask } = Shared.core();
    if (damage <= 0 || player.getHitpoints() <= 0) return;
    const hit = blockNow(player, new HitDamage(damage, HitMask.RED).setSource(this.vasa));
    const dealt = hit.getDamage(); // more than the player has left, if it is
    hit.onApplied((taken) => {
      if (taken <= 0 || !this.alive()) return;
      if (CombatFactory.wearingRecoilRing(player)) CombatFactory.handleRecoil(player, this.vasa, taken);
      if (player.hasVengeanceReturn()) CombatFactory.handleVengeance(player, this.vasa, dealt);
    });
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  }

  /** The room's tiles one can walk to from the middle; its map also has open tiles shut in by walls. */
  arena(middle) {
    const { RegionManager } = Shared.core();
    const key = (tile) => `${tile.getX()},${tile.getY()}`;
    const found = new Map([[key(middle), middle]]);
    for (const tile of found.values()) {
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const next = tile.transform(dx, dy);
        if (found.has(key(next)) || this.raid.roomAt(next) !== this) continue;
        if (RegionManager.canMovestart(tile, next, 1, 1, this.map)) found.set(key(next), next);
      }
    }
    return [...found.values()];
  }

  tileAround(arena, middle, min, max) {
    const tiles = arena.filter((tile) => {
      const away = tile.getDistance(middle);
      return away >= min && away <= max;
    });
    return tiles.length ? Shared.randomOf(tiles) : middle;
  }

  /** A live crystal other than the last, or a new one lit when none is left. */
  chooseCrystal() {
    const live = this.crystals.map((crystal, index) => (crystal?.isRegistered() && crystal.getHitpoints() > 0 ? index : -1)).filter((index) => index >= 0);
    const choices = live.filter((index) => index !== this.current);
    if (live.length === 0) {
      const index = Shared.randomOf([0, 1, 2, 3].filter((other) => other !== this.current));
      this.lightCrystal(index);
      this.current = index;
    } else {
      this.current = choices.length ? Shared.randomOf(choices) : live[0];
    }
    this.timer ??= Shared.random(...CRYSTAL_TIMER);
    if (this.timer <= 0) this.timer = Shared.random(...CRYSTAL_TIMER);
    this.state = "walking";
    this.arrived = false;
    this.siphoned = 0;
    const stand = this.standAt(this.current);
    Shared.core().PathFinder.calculateWalkRoute(this.vasa, stand.getX(), stand.getY());
  }

  /** His south-west tile at this corner's crystal. */
  standAt(index) {
    const crystal = this.crystalTiles[index];
    const north = crystal.getY() > this.home.getY();
    const east = crystal.getX() > this.home.getX();
    const [x, y] = STAND[`${north ? "NORTH" : "SOUTH"}_${east ? "EAST" : "WEST"}`];
    const { Location } = Shared.core();
    return new Location(crystal.getX() + x, crystal.getY() + y, crystal.getZ());
  }

  lightCrystal(index) {
    this.crystalObjects[index] = Shared.replaceObject(this.map, this.crystalObjects[index], OBJECT.LIT);
    const crystal = this.spawnNpc(NPC.CRYSTAL, this.crystalTiles[index].clone());
    if (crystal) {
      crystal.__coxCrystal = index;
      crystal.__coxCrystalsBefore = this.crystalsLit ?? 0;
      this.crystalsLit = crystal.__coxCrystalsBefore + 1;
      crystal.setStatRestoreTicks(STAT_RESTORE_TICKS.CRYSTAL);
      // rsprox captures: a crystal never turns to whoever strikes it.
      crystal.setFlag?.("combat:keep-facing");
      crystal.setFlag?.("combat:no-retaliate");
    }
    this.crystals[index] = crystal;
  }

  walking() {
    const crystal = this.crystals[this.current];
    if (!this.standing(crystal)) return this.goHome();
    const there = !this.vasa.getMovementQueue().isMovings() && this.atStand(this.standAt(this.current));
    if (there && this.arrived) {
      this.state = "siphoning";
      this.siphonTicks = 0;
      Shared.animate(this.vasa, ANIM.SIPHON);
      this.vasa.setNpcTransformationId(NPC.SIPHONING);
      this.vasa.setTakesNoDamage(true);
      return undefined;
    }
    this.boulders();
    // He starts to siphon the tick after the one he stops in.
    if (there) this.arrived = true;
    return undefined;
  }

  /** Stopped, he is there if the route has nowhere nearer to take him: in places the walls keep him a tile short. */
  atStand(stand) {
    if (this.vasa.getLocation().equals(stand)) return true;
    if (Shared.core().PathFinder.calculateWalkRoute(this.vasa, stand.getX(), stand.getY()) > 0) return false;
    if (this.vasa.getLocation().getDistance(stand) <= 2) return true;
    Shared.walkStraight(this.vasa, stand);
    return false;
  }

  /** A crystal that is there to be siphoned. */
  standing(crystal) {
    return Boolean(crystal?.isRegistered()) && crystal.getHitpoints() > 0 && !crystal.__coxFelled;
  }

  /**
   * Wiki (Mod Ash): 1% and Defence 10% + 1 every 2 ticks while the crystal stands. The hitpoints
   * only come back if the timer runs out; a crystal felled first loses them.
   */
  siphon() {
    const crystal = this.crystals[this.current];
    if (!this.standing(crystal)) {
      this.siphoned = 0;
      Shared.animate(this.vasa, ANIM.SIPHONED);
      this.vasa.setNpcTransformationId(NPC.VASA);
      this.pulse = PULSE - BROKEN.TO_PULSE;
      this.goHome();
      this.lightAt = this.raid.ticks + BROKEN.LIGHT;
      return undefined;
    }
    if (++this.siphonTicks % 2 === 1) {
      Shared.areaSound(this.raiders(), SOUND.SIPHON, this.centre(), { range: 12 });
      const share = Math.max(1, Math.floor(this.vasa.getMaxHitpoints() * 0.01));
      this.siphoned += share;
      this.vasa.showHitsplat?.(share, { mine: SIPHON_HITSPLAT, others: SIPHON_HITSPLAT });
      const defence = this.vasa.getDefinition().getStats()[Monsters.LEVELS.DEFENCE];
      this.vasa.setDefenceLevel(Math.min(defence, this.vasa.getDefenceLevel() + Math.floor(defence / 10) + 1));
    }
    if (--this.timer <= 0) {
      const index = this.current;
      this.crystals[index] = null;
      Shared.animate(this.vasa, ANIM.SIPHONED);
      this.vasa.setNpcTransformationId(NPC.VASA);
      Shared.healSplat(this.vasa, Math.min(this.siphoned, this.vasa.getMaxHitpoints() - this.vasa.getHitpoints()));
      this.siphoned = 0;
      // On his pulse, 0 to 3 ticks on (820 four times, a solo capture once).
      Shared.later(this.raid, this.ticksToPulse(), () => {
        this.removeNpc(crystal);
        this.crystalObjects[index] = Shared.replaceObject(this.map, this.crystalObjects[index], OBJECT.DARK);
      });
      this.goHome(true);
    }
    return undefined;
  }

  goHome(special = false) {
    this.vasa.setTakesNoDamage(false);
    this.state = "returning";
    this.specialNext = special;
    this.waited = 0;
    this.leaving = LEAVE_TICKS;
    this.lightAt = null;
  }

  /** His own beat: a broken crystal moves it off the raid's. */
  ticksToPulse() {
    return (PULSE - (this.pulse % PULSE)) % PULSE;
  }

  /** Back to the centre, his first step 2 ticks after 7414: the timer run out (820 four times) or the crystal felled (3285, 3389). */
  returning() {
    this.boulders();
    if (this.leaving > 0) {
      if (--this.leaving === 0) Shared.core().PathFinder.calculateWalkRoute(this.vasa, this.home.getX(), this.home.getY());
      return;
    }
    if (this.vasa.getMovementQueue().isMovings()) return;
    if (!this.vasa.getLocation().equals(this.home)) {
      Shared.walkStraight(this.vasa, this.home);
      return;
    }
    if (this.specialNext) {
      this.special();
      return;
    }
    if (this.lightAt != null ? this.raid.ticks >= this.lightAt : this.waited++ >= 3) this.chooseCrystal();
  }

  /** His footsteps, and every 3 ticks a boulder at each raider within 8 tiles, not under him. */
  boulders() {
    Shared.areaSound(this.raiders(), SOUND.STEP, this.vasa.getLocation(), { range: 12 });
    Shared.areaSound(this.raiders(), SOUND.STEP, this.vasa.getLocation(), { delay: Shared.random(5, 9), range: 12 });
    this.boulderFrom ??= this.raid.ticks;
    if ((this.raid.ticks - this.boulderFrom) % BOULDER_EVERY !== 0) return;
    const middle = this.centre();
    const max = Monsters.maxHitFor(this.vasa, BOULDER_BASE, Monsters.LEVELS.RANGED);
    const targets = this.raiders().filter((player) => !this.under(player) && player.getLocation().getDistance(middle) <= 8 + 2);
    if (targets.length === 0) return;
    const { Projectile } = Shared.core();
    Shared.areaSound(this.raiders(), SOUND.BOULDER, middle, { loops: targets.length, range: 15 });
    targets.forEach((player, index) => {
      const tile = player.getLocation().clone();
      new Projectile(middle, tile, null, GFX.BOULDER, index * 5, 90, 37, 2, this.map)
        .withAngle(5)
        .withProgress(30)
        .sendProjectile();
      Shared.later(this.raid, 2, () => {
        if (!this.alive()) return;
        Shared.graphicAt(this.raiders(), GFX.BOULDER_HIT, tile);
        Shared.areaSound(this.raiders(), SOUND.BOULDER_HIT, tile, { range: 8 });
        for (const raider of this.raiders()) {
          if (raider.getLocation().getDistance(tile) <= 1) Shared.strike(this.vasa, raider, "ranged", max, 0, { prayerMultiplier: 1 / 3 });
        }
      });
    });
  }

  /**
   * Vasa at a crystal or preparing his spell; a crystal he isn't at, and any crystal to Ranged, the ranged thrall's
   * included (Wiki, Glowing crystal). Rebounds do nothing to him at a crystal alone (NPC.setTakesNoDamage): those of
   * his spell's blast land in full (236/911325 t8576-8577, 239/930012 t1902-1903).
   */
  immune(npc, hit) {
    if (npc === this.vasa) return this.casting() || npc.getNpcTransformationId() === NPC.SIPHONING;
    return isCrystal(npc) && (this.crystalIdle(npc) || hit.getCombatType?.() === Shared.core().CombatType.RANGED);
  }

  casting() {
    return this.state === "special" || this.state === "waking";
  }

  crystalIdle(crystal) {
    return Boolean(crystal.__coxFelled) || this.state !== "siphoning" || this.crystals[this.current] !== crystal;
  }

  modifyHit(npc, hit) {
    const attacker = hit.getAttacker?.()?.isPlayer?.() ? hit.getAttacker().getAsPlayer() : null;
    const crystal = isCrystal(npc);
    if (hit.getBlockedDamage() !== undefined && attacker && !hit.isStatusDamage()) {
      if (npc === this.vasa && this.casting()) attacker.sendMessage("Vasa Nistirio is preparing a powerful spell and can ignore your puny attack.");
      else if (crystal && this.crystalIdle(npc)) attacker.sendMessage("The crystal is currently invulerable to damage.");
    }
    const factor = crystal && !hit.rolledResistance ? this.resistance(npc, hit) : 1;
    if (factor === 1) return;
    hit.multiplyRolls(factor);
  }

  /** ::coxclear: he falls as he would (the fire and the exit crystals go), then the rest goes. */
  devFinish() {
    if (this.state !== "dead" && this.vasa) this.onNpcDeath(this.vasa, null);
    Shared.later(this.raid, 8, () => this.cleanup());
  }

  /** A crystal takes a third from magic, off the rolled hitsplats (Room.resistance). */
  resistance(npc, hit) {
    return isCrystal(npc) && hit.getCombatType?.() === Shared.core().CombatType.MAGIC ? 1 / 3 : 1;
  }

  /** rsprox captures (843, 3282): two 3834 from his tile with his death, beside the death sound of his own. */
  beforeNpcDeath(npc) {
    if (isCrystal(npc)) {
      // rsprox captures (820, 3389, solo): a crystal has no death of its own; it is gone the tick after its last hit.
      if (!npc.__coxFelled) Shared.later(this.raid, 1, () => this.fell(npc));
      npc.__coxFelled = true;
      return true;
    }
    if (npc === this.vasa) {
      Shared.areaSound(this.raiders(), 3834, npc.getLocation(), { delay: 30, range: 12 });
      Shared.areaSound(this.raiders(), 3834, npc.getLocation(), { delay: 38, range: 12 });
    }
    return false;
  }

  /** A felled crystal goes, and its corner darkens. */
  fell(crystal) {
    const index = this.crystals.indexOf(crystal);
    this.removeNpc(crystal);
    if (index < 0) return;
    this.crystals[index] = null;
    this.crystalObjects[index] = Shared.replaceObject(this.map, this.crystalObjects[index], OBJECT.DARK);
  }

  onNpcDeath(npc, killer) {
    if (npc !== this.vasa) return this.fell(npc);
    this.state = "dead";
    this.completed = true;
    Books.leaveBossBook(this, Books.BOOKS.VASA_NISTIRIO, npc, 2);
    if (killer) {
      for (const player of this.raid.players) Shared.raidMessage(player, `As Vasa Nistirio is slain by ${Shared.displayName(killer)}, supplies are dropped for all.`);
    }
    if (this.teleports < 2) Achievements.complete(this.raiders(), "Stop Drop and Roll");
    for (const player of [...(this.near ?? []), ...(this.far ?? [])]) this.raid.stateOf(player).noPrayerUntil = 0;
    const { ObjectManager, Animation } = Shared.core();
    const crystals = this.crystals.filter(Boolean);
    const fire = this.fire;
    this.fire = null;
    Shared.later(this.raid, this.ticksToPulse(), () => {
      for (const crystal of crystals) this.removeNpc(crystal);
      if (fire) ObjectManager.deregister(fire, true);
      const viewers = this.raiders();
      for (const exit of this.exits) {
        for (const player of viewers) player.getPacketSender().sendObjectAnimation(exit, new Animation(7506));
        Shared.areaSound(viewers, 1021, exit.getLocation(), { range: 10 });
        Shared.areaSound(viewers, 3821, exit.getLocation(), { delay: 5, range: 10 });
        Shared.later(this.raid, 4, () => ObjectManager.deregister(exit, true));
      }
    });
  }
}

Raid.registerRoom("VASA_NISTIRIO", VasaRoom);

/** Vasa's attacks and his crystals are the room's; the core combat stays out. */
function passiveCombat(api) {
  const { CombatMethod, CombatType } = api.core;
  return class VasaPassive extends CombatMethod {
    type() {
      return CombatType.RANGED;
    }

    canAttack() {
      return false;
    }

    hits() {
      return [];
    }
  };
}

function noPrayers(event) {
  const raid = Raid.raidOf(event.player);
  if (!raid || !(raid.stateOf(event.player).noPrayerUntil > raid.ticks)) return;
  event.disabled = true;
  event.message = "Vasa Nistirio has blocked your use of prayers.";
  Shared.sound(event.player, SOUND.PRAYERS);
}

function crossFire(event) {
  const room = Raid.raidOf(event.player)?.roomAt(event.player.getLocation());
  if (!(room instanceof VasaRoom)) return false;
  Shared.crossFire(event.player, event.object);
  return true;
}

module.exports = function registerCoxVasa(api) {
  Shared.bind(api);
  api.registerNpcCombatMethodProvider(Object.values(NPC), passiveCombat(api));
  api.onPrayerDisabled(noPrayers);
  Shared.onObjectIds(api, [OBJECT.FIRE], crossFire);
};

Object.assign(module.exports, { VasaRoom, NPC, OBJECT, GFX, SPECIAL, ANIM, CENTRE_TILES, NEAR_RANGE });
