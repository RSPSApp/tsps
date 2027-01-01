"use strict";

/**
 * The Muttadiles' room: past the noxious tendrils a small muttadile fights while the large one
 * lurks in the water; once the small one dies the large one comes out. Both eat from the meat
 * tree to heal unless it's chopped down.
 *
 * Wiki (Muttadile; Meat tree):
 * - The submerged large muttadile is unattackable and fires erratic Magic: each player it sees
 *   has a 1 in 3 chance of being targeted.
 * - The small one uses Ranged at a distance and Melee up close. The large one uses all three;
 *   up close it stomps everyone in melee range for up to 50% more than its melee max (crush);
 *   at a distance it keeps one style for at least three attacks.
 * - Max hits at the Wiki's scale: small 28 melee, 30 Ranged; large 72 stomp, 48 melee, 45
 *   Ranged, 23 Magic. Their stats recover 1 per 15 ticks (Mod Ash).
 * - At about half health they go to the meat tree and eat up to half their health, at most
 *   three times, giving up after about 15 seconds if they can't reach it.
 * - The meat tree has 5 x the party's total Woodcutting (at least 100). A chop succeeds 20% at
 *   Woodcutting 1 to 78% at 99 and takes off (level / 2) -7 to +3; the axe doesn't matter.
 *   Cutting it gives points.
 * rsprox captures (recordings 820, 843, 3282, 3285, 3389):
 * - The tendrils, the meat tree and both muttadiles are there when the room is loaded.
 *   Passing the tendrils is a two-tile walk with sound 3728.
 * - Submerged, the large one fires every 6 ticks at raiders it picks: projectile 393 (from 61
 *   client cycles to 56 + 5 a tile, angle 5, progress 128, heights 250 to 146; sound 162, range
 *   15).
 * - Until a raider passes the tendrils the small one wanders about its start, a tile a tick.
 * - Both walk, in 4-tick turns from their last attack (see `turn`): three ticks after it they let go of the raider
 *   for a tick, and may step towards a spot picked at random.
 * - The small one bites (7420) up close and spits (7421) at range: projectile 1291 (from 5
 *   cycles to 61 + 5 a tile, angle 5, progress 115, heights 100 to 146; sound 385, range 10),
 *   every 4 ticks.
 * - The small one dies (7426) and goes 3 ticks later; that tick the large one emerges (7423),
 *   crawling out a tile a tick for 5 ticks (west on the map in the west and north versions,
 *   south in the east one), turns to 7563 on the 5th, when it can be attacked, and attacks 2 later:
 *   the same spit (to 56 + 5 a tile, progress 250, from height 185), its magic 7422 with
 *   projectile 393 (sound 162, range 10), a slam 7424 up close (sound 163, range 6, 30 cycles'
 *   delay) and bites.
 * - Below half health they go to the meat tree and eat: 3 bites on 3 ticks running (7420),
 *   each healing 15% of their hitpoints; at most three meals.
 * - Chopping the tree: "You swing your axe...", a roll every 5 ticks, "You hack away some of
 *   the meat." and a hitsplat on the tree when it takes. The felled tree is 30013 on the same
 *   tile (3282).
 * - The large one gone ("As the Muttadile is slain by <name>, supplies are dropped for all.",
 *   as for the small one), the exit crystal shatters the tick after and is gone 4 ticks later
 *   with the tendrils (843, 3282).
 * Tiles: the tree, tendrils (rotations 0 and 1 in that order, whatever the room's turn), large
 *   and small ones and exit crystal are checked for the north version (3389) and the east one
 *   (820, 843, 3282, 3285); the west one, its crawl west included, for a solo run.
 * - The room wakes when a raider passes the tendrils.
 * Not on the Wiki (to check against a capture): passing them again costing 22.5% of your hitpoints; the submerged
 *   one's base (23, as the large one's magic); Ranged and Magic prayers letting a third
 *   through; the large one's magic splashing those beside its path; 45 XP a chop.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Books = require("./Books.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");
const Achievements = require("./CombatAchievements.ChambersOfXeric");

const NPC = { SUBMERGED: 7561, SMALL: 7562, LARGE: 7563, TREE: 7564 };
/** The cache's name for NPC 7564, colour tags and all: name hooks match it exactly. */
const MEAT_TREE_NAME = "<col=00ffff>Meat tree</col>";
const OBJECT = { TENDRILS: 29767, ROCKS: 30012, FELLED_TREE: 30013 };
const BASE = { SUBMERGED_MAGIC: 23, SMALL_RANGED: 30, LARGE_RANGED: 45, MAGIC: 23 };
const ANIM = { EMERGE: 7423, BITE: 7420, RANGED: 7421, MAGIC: 7422, STOMP: 7424 };
const SOUND = { SPIT: 385, MAGIC: 162, SLAM: 163, TENDRILS: 3728 };
/** Captured flights: start and the arc; the end is `end` + 5 client cycles a tile. */
const FLIGHT = {
  SPIT: { id: 1291, start: 5, end: 61, angle: 5, progress: 115, startHeight: 25, endHeight: 36 },
  LARGE_SPIT: { id: 1291, start: 5, end: 56, angle: 5, progress: 250, startHeight: 46, endHeight: 36 },
  MAGIC: { id: 393, start: 61, end: 56, angle: 5, progress: 128, startHeight: 62, endHeight: 36 },
};
const EAT = { TIMES: 3, GIVE_UP: 25, BITES: 3, SHARE: 0.15 };
const SUBMERGED_EVERY = 6;
const REACH = 10;
/**
 * A turn, in ticks from the last attack, over eight solo fights. LET_GO: it drops the raider for that tick and takes a step
 * towards a spot it picked, 58 of 66 such steps within an eighth turn of the one before. It picks a spot on 22 of 227 ticks
 * it let go standing, an idle NPC's 1 in 8 less the blocked ones. SPOT is how far from where it started: before anyone
 * passes the tendrils the small one wanders freely (79 steps in 170 ticks), at most 9 tiles off on an axis; 10 is a guess.
 * Out of reach it walked in on 38 of 131 turns; beside the raider it shot on 22 of 132. A walk in lasts the two ticks left.
 */
const TURN = { TICKS: 4, LET_GO: 3, PICKS_SPOT: 8, SPOT: 10, WALKS_IN: 4, SHOOTS_BESIDE: 6 };
/** While it has let go its step may take it over a raider. */
const WALKS_OVER = "movement:walk-through-entities";
/**
 * Only a hit landing on the tick it lets go turns it. The core turns a monster to whoever hits it in multi-combat; in 820 (four
 * raiders) the recorder's hits in the first two ticks of a turn did so once in 51, on the third 10 times in 25.
 */
const IGNORES_HITS = "combat:no-retaliate";
/**
 * The large one's stomp all but never misses and gets through Protect from Melee: 13 of 14 landed through it in a solo
 * recording, for up to 35. The half is an estimate.
 */
const STOMP = { prayerMultiplier: 1 / 2 };
/** The large one while its stomp is being rolled; the rolls are made at once, inside the strike. */
let stomping = null;
const EMERGE = { STEPS: 5, ATTACK_AFTER: 2 };
const CHOP_EVERY = 5;
/** Their sizes on the map's grid, and the Wiki's rate their stats recover at (1 per 15 ticks). */
const SIZE = { SMALL: 3, LARGE: 5 };
const STAT_RESTORE_TICKS = 15;
/** After the large one goes: the crystal shatters, then it and the tendrils are gone. */
const AFTER_LARGE = { SHATTER: 1, TENDRILS: 5 };

/** Cache tiles by version. */
const TREE_TILES = [{ x: 3268, y: 5320 }, { x: 3301, y: 5320 }, { x: 3350, y: 5317 }];
const TENDRIL_TILES = [[{ x: 3279, y: 5313 }, { x: 3280, y: 5313 }], [{ x: 3311, y: 5313 }, { x: 3312, y: 5313 }], [{ x: 3343, y: 5313 }, { x: 3344, y: 5313 }]];
const CRYSTAL_TILES = [{ x: 3270, y: 5328 }, { x: 3308, y: 5335 }, { x: 3352, y: 5327 }];
const LARGE_TILES = [{ x: 3282, y: 5330 }, { x: 3314, y: 5330 }, { x: 3337, y: 5330 }];
const SMALL_TILES = [{ x: 3279, y: 5317 }, { x: 3311, y: 5317 }, { x: 3343, y: 5318 }];
/** The way the large one crawls out, on the cache's map, by version. */
const EMERGE_STEP = [[-1, 0], [-1, 0], [0, -1]];

/** Wiki (Mod Ash): 20% at Woodcutting 1 to 78% at 99. */
function chopChance(level) {
  return 0.2 + ((Math.min(99, Math.max(1, level)) - 1) * 0.58) / 98;
}

/** Wiki (Mod Ash): level / 2, -7 to +3. */
function chopDamage(level) {
  return Math.max(1, Math.floor(level / 2) + Shared.random(-7, 3));
}

class MuttadileRoom extends Raid.Room {
  constructor(raid, record) {
    super(raid, record);
    this.woken = false;
    this.tendrilCrossers = new Set();
  }

  load() {
    const variant = this.record.variant;
    const tree = TREE_TILES[variant];
    const { GameObject, ObjectManager } = Shared.core();
    this.treeTile = this.tile(tree.x, tree.y, 2);
    this.treeBase = new GameObject(OBJECT.ROCKS, this.treeTile.clone(), 10, 0, this.map);
    ObjectManager.register(this.treeBase, true);
    this.tree = this.spawnNpc(NPC.TREE, this.treeTile.clone(), { scale: false });
    if (this.tree) {
      const woodcutting = [...this.raid.players].reduce((sum, player) => sum + Shared.baseLevel(player, "WOODCUTTING"), 0);
      const health = Math.max(100, 5 * woodcutting);
      this.tree.setMaxHitpoints(health);
      this.tree.setHitpoints(health);
    }
    this.blockExit(CRYSTAL_TILES);
    this.tendrilTiles = TENDRIL_TILES[variant].map((spot) => this.tile(spot.x, spot.y));
    this.tendrils = this.tendrilTiles.map((tile, index) => {
      const tendril = new GameObject(OBJECT.TENDRILS, tile, 10, index, this.map);
      ObjectManager.register(tendril, true);
      return tendril;
    });
    this.small = this.spawnNpc(NPC.SMALL, this.tile(SMALL_TILES[variant].x, SMALL_TILES[variant].y, SIZE.SMALL), { wanderRadius: TURN.SPOT });
    this.large = this.spawnNpc(NPC.SUBMERGED, this.tile(LARGE_TILES[variant].x, LARGE_TILES[variant].y, SIZE.LARGE));
    // rsprox 843, 3282, 3389: in the water she comes into view facing north-west (768).
    this.large?.setFaceAngle(768);
    this.largeState = "submerged";
    for (const npc of [this.small, this.large]) {
      if (!npc) continue;
      npc.__coxMeals = 0;
      npc.setStatRestoreTicks(STAT_RESTORE_TICKS);
    }
  }

  tick() {
    if (!this.woken) return undefined;
    if (this.completed) return undefined;
    if (this.large && this.largeState === "submerged" && this.small?.isRegistered() && this.raid.ticks % SUBMERGED_EVERY === 0) this.erratic();
    for (const npc of [this.small, this.large]) {
      if (!npc?.isRegistered() || npc.getHitpoints() <= 0) continue;
      if (npc.__coxEating) this.eat(npc);
      else if (npc === this.small || this.largeState === "out") {
        this.considerEating(npc);
        if (!npc.__coxEating) {
          this.turn(npc);
        }
      }
    }
    return undefined;
  }

  /** Wiki (Mod Ash): each raider it can see has a 1 in 3 chance of being hit. */
  erratic() {
    const large = this.large;
    for (const player of this.raiders()) {
      if (player.getHitpoints() <= 0 || Shared.random(1, 3) !== 1) continue;
      const delay = fly(this.map, large, player, FLIGHT.MAGIC);
      Shared.areaSound(this.raiders(), SOUND.MAGIC, large.getLocation(), { delay: 10, range: 15 });
      Shared.strike(large, player, "magic", Monsters.maxHitFor(large, BASE.SUBMERGED_MAGIC, Monsters.LEVELS.MAGIC), delay, { prayerMultiplier: 1 / 3 });
    }
  }

  /** Wiki: below half health, up to three meals from the meat tree while it stands. */
  considerEating(npc) {
    if (!this.tree?.isRegistered() || this.tree.getHitpoints() <= 0) return;
    if (npc.__coxMeals >= EAT.TIMES || npc.getHitpoints() >= npc.getMaxHitpoints() / 2 || Shared.random(0, 2) !== 0) return;
    npc.__coxEating = { since: this.raid.ticks, bites: EAT.BITES };
    npc.__coxMeals++;
    npc.__coxMelee = null;
    npc.__coxAttackedAt = null;
    npc.__coxSpot = null;
    npc.removeFlag(WALKS_OVER);
    npc.getCombat().reset();
    npc.setPositionToFace(this.treeTile);
    Shared.core().PathFinder.calculateEntityRoute(npc, this.tree);
  }

  /**
   * Its turn, counted from its last attack: on the third tick it lets go of the raider, on the fourth it chooses what to
   * do, and a walk in has the next two before it lets go again.
   */
  turn(npc) {
    npc.removeFlag(WALKS_OVER);
    const combat = npc.getCombat();
    const since = npc.__coxAttackedAt == null ? 0 : this.raid.ticks - npc.__coxAttackedAt;
    if (since % TURN.TICKS === TURN.LET_GO) {
      this.letGo(npc);
      return;
    }
    const chooses = since > 0 && since % TURN.TICKS === 0;
    if (chooses) {
      const raider = this.pickRaider(npc);
      if (raider && raider !== combat.getTarget()) combat.attack(raider);
    }
    this.engage(npc);
    if (chooses) this.choose(npc);
  }

  /**
   * Any raider it could shoot, or any at all. 820: 16 of 52 attacks were at the raider of the one before, where a random pick
   * of four makes 13. That it looks no further than its reach is ours.
   */
  pickRaider(npc) {
    const raiders = this.raiders().filter((player) => player.getHitpoints() > 0);
    const { CombatRange } = Shared.core();
    const near = raiders.filter((player) => CombatRange.within(npc, player, REACH) || CombatRange.overlapsEntities(npc, player));
    return Shared.randomOf(near.length ? near : raiders);
  }

  /**
   * A raider's hit landing on the tick it lets go takes it at once: it stands, and as often as not strikes a tick late
   * (solo, its next attack 5 ticks after the last in 9 such turns and 4 in 6; still on the raider in 27 of 31, 50 of 257 unhit).
   */
  hitBy(npc, player) {
    const combat = npc.getCombat();
    if (npc.__coxLetGoAt !== this.raid.ticks || npc.__coxEating || combat.getTarget() || npc.getHitpoints() <= 0) return;
    combat.attack(player);
    if (Shared.random(0, 1) === 0) combat.extendAttackDelay(TURN.TICKS + 1 - TURN.LET_GO);
  }

  /** For a tick it has no target and takes a step towards its spot, over the raider if they are in the way. */
  letGo(npc) {
    const { PathFinder, Location } = Shared.core();
    const combat = npc.getCombat();
    const target = combat.getTarget();
    // What is left of a walk in is walked first.
    if (npc.__coxMelee && target) npc.__coxSpot = PathFinder.naiveEntityDestination(npc, target);
    npc.__coxMelee = null;
    npc.__coxLetGoAt = this.raid.ticks;
    npc.setFlag(WALKS_OVER);
    combat.reset();
    if (Shared.random(1, TURN.PICKS_SPOT) === 1) {
      const start = npc.getSpawnPosition();
      npc.__coxSpot = new Location(start.getX() + Shared.random(-TURN.SPOT, TURN.SPOT), start.getY() + Shared.random(-TURN.SPOT, TURN.SPOT), npc.getLocation().getZ());
    }
    if (npc.__coxSpot?.equals(npc.getLocation())) npc.__coxSpot = null;
    if (!npc.__coxSpot) return;
    const movement = npc.getMovementQueue();
    movement.addCheckpoint(npc.__coxSpot);
  }

  /** Melee or a shot. Out of reach, melee is a walk in, which starts the tick after. */
  choose(npc) {
    const target = npc.getCombat().getTarget();
    if (!target) return;
    const beside = this.reachableBy(npc, target);
    const near = beside || Shared.core().CombatRange.overlapsEntities(npc, target);
    npc.__coxMelee = !near ? Shared.random(1, TURN.WALKS_IN) === 1 : Shared.random(1, TURN.SHOOTS_BESIDE) !== 1;
    npc.__coxMeleeFrom = this.raid.ticks + 1;
    if (!npc.__coxMelee || beside) return;
    npc.__coxSpot = null;
    npc.getCombat().extendAttackDelay(1);
  }

  /** Straight at the tree, whatever the map blocks, to beside it on the side it comes from. */
  walkToTree(npc) {
    const beside = (from, tree) => Math.min(Math.max(from, tree - npc.getSize()), tree + this.tree.getSize());
    const at = npc.getLocation();
    const { Location } = Shared.core();
    Shared.walkStraight(npc, new Location(beside(at.getX(), this.treeTile.getX()), beside(at.getY(), this.treeTile.getY()), at.getZ()));
  }

  eat(npc) {
    const meal = npc.__coxEating;
    if (!this.tree?.isRegistered() || this.tree.getHitpoints() <= 0 || this.raid.ticks - meal.since > EAT.GIVE_UP && meal.bitten !== true) {
      npc.__coxEating = null;
      return;
    }
    const reach = npc.getLocation().getDistance(this.treeTile) <= npc.getSize() + 1;
    if (!reach) {
      const movement = npc.getMovementQueue();
      if (!movement.isMovings()) {
        Shared.core().PathFinder.calculateEntityRoute(npc, this.tree);
        // Big as it is, the route finder has no step for it from much of the room; live walks it to the tree.
        if (movement.size() === 0) this.walkToTree(npc);
      }
      return;
    }
    meal.bitten = true;
    Shared.animate(npc, ANIM.BITE);
    const healed = Math.min(Math.floor(npc.getMaxHitpoints() * EAT.SHARE), npc.getMaxHitpoints() - npc.getHitpoints());
    if (healed > 0) this.fed = true;
    Shared.healSplat(npc, healed);
    if (--meal.bites <= 0) npc.__coxEating = null;
  }

  /** The small one is gone: the large one crawls out a tile a tick, then turns and fights. */
  emerge() {
    const large = this.large;
    if (!large?.isRegistered()) return;
    this.largeState = "emerging";
    Shared.animate(large, ANIM.EMERGE);
    const variant = this.record.variant;
    const [stepX, stepY] = EMERGE_STEP[variant];
    large.setFaceAngle(null);
    Shared.walkStraight(large, this.tile(LARGE_TILES[variant].x + stepX * EMERGE.STEPS, LARGE_TILES[variant].y + stepY * EMERGE.STEPS, SIZE.LARGE));
    Shared.later(this.raid, EMERGE.STEPS, () => large.isRegistered() && large.setNpcTransformationId(NPC.LARGE));
    Shared.later(this.raid, EMERGE.STEPS + EMERGE.ATTACK_AFTER, () => {
      this.largeState = "out";
    });
  }

  /** The large one until it is out of the water: it can be fought as soon as it has turned to 7563 (captures). */
  immune(npc) {
    return npc === this.large && npc.getNpcTransformationId() !== NPC.LARGE;
  }

  /** Its magic from the water hurts raiders; what rebounds from it doesn't hurt it there ("unattackable", Wiki). */
  blocksRebounds(npc) {
    return this.immune(npc);
  }

  /** The death hook fires as the NPC goes, 3 ticks after its death animation. */
  onNpcDeath(npc, killer) {
    if (killer && (npc === this.small || npc === this.large)) {
      for (const player of this.raid.players) Shared.raidMessage(player, `As the Muttadile is slain by ${Shared.displayName(killer)}, supplies are dropped for all.`);
    }
    if (npc === this.small) {
      // Captures: on the raid's next pulse, 0 to 3 ticks after it goes (8 of 8).
      Shared.later(this.raid, this.ticksToPulse(), () => this.emerge());
      return;
    }
    if (npc === this.tree) {
      Shared.replaceObject(this.map, this.treeBase, OBJECT.FELLED_TREE);
      return;
    }
    if (npc !== this.large) return;
    Books.leaveBossBook(this, Books.BOOKS.MUTTADILES, npc, 2);
    if (!this.fed) Achievements.complete(this.raiders(), "Mutta-diet");
    Shared.later(this.raid, AFTER_LARGE.SHATTER, () => this.clearExit());
    const tendrils = this.tendrils ?? [];
    Shared.later(this.raid, AFTER_LARGE.TENDRILS, () => tendrils.forEach((tendril) => Shared.core().ObjectManager.deregister(tendril, true)));
  }

  /** Until now the small one wandered as an idle NPC does; from here its steps are its turns'. */
  wake() {
    this.woken = true;
    this.small?.getMovementCoordinator().setRadius(0);
    for (const npc of [this.small, this.large]) npc?.setFlag(IGNORES_HITS);
  }

  /** Passing the tendrils (not on the Wiki): two tiles on, 22.5% of your hitpoints after the first time. */
  passTendrils(player, tendril) {
    if (this.completed) {
      player.sendMessage("The tendril is about to collapse!");
      return;
    }
    if (player.__coxBalancing) return;
    const name = player.getUsername();
    if (this.tendrilCrossers.has(name)) Shared.damage(player, Math.floor(player.getHitpoints() * 0.225));
    this.tendrilCrossers.add(name);
    Shared.sound(player, SOUND.TENDRILS);
    // 843, 3389: the small one first spits 2 ticks after a raider is through, however near they stood before.
    if (!this.woken) Shared.later(this.raid, 2, () => this.wake());
    const at = tendril.getLocation();
    const here = player.getLocation();
    const { Location } = Shared.core();
    const dx = Math.sign(at.getX() - here.getX());
    const dy = dx === 0 ? Math.sign(at.getY() - here.getY()) : 0;
    Shared.balanceWalk(player, new Location(here.getX() + dx * 2, here.getY() + dy * 2, here.getZ()), -1, null);
  }

  chop(player) {
    const axe = Shared.axeOf(player);
    if (!axe) {
      player.sendMessage("You do not have an axe which you have the woodcutting level to use.");
      return;
    }
    if (!this.tree?.isRegistered() || this.tree.getHitpoints() <= 0) {
      player.sendMessage("The tree has died.");
      return;
    }
    Shared.spam(player, "You swing your axe...");
    let ticks = 0;
    Shared.action(player, {
      first: 1,
      interval: 1,
      step: () => {
        if (!this.tree?.isRegistered() || this.tree.getHitpoints() <= 0) return false;
        if (ticks++ % 4 === 0) Shared.animate(player, axe.animation);
        // 3285: the rolls keep one 5-tick grid however often the axe is swung anew.
        if (this.raid.ticks % CHOP_EVERY !== 0) return true;
        const level = Shared.level(player, "WOODCUTTING");
        if (Math.random() >= chopChance(level)) return true;
        Shared.addXp(player, "WOODCUTTING", 45);
        const damage = chopDamage(level);
        // Live captures (33 chops): a tenth of what the chop rolled, the tick after it, the last one's too.
        Shared.later(this.raid, 1, () => this.raid.addPoints(player, Math.floor(damage / 10)));
        const left = this.tree.getHitpoints() - damage;
        if (left <= 0) {
          for (const viewer of this.raiders()) Shared.sound(viewer, 2734);
          player.sendMessage("You hack away the final pieces of meat.");
          this.tree.setHitpoints(0);
          this.removeNpc(this.tree);
          this.onNpcDeath(this.tree);
          return false;
        }
        Shared.damage(this.tree, this.tree.getHitpoints() - left);
        Shared.sound(player, 2070);
        Shared.spam(player, "You hack away some of the meat.");
        return true;
      },
      stop: () => Shared.animate(player, -1),
    });
  }
}

Raid.registerRoom("MUTTADILES", MuttadileRoom);

/**
 * A captured flight from an NPC to a player: it ends 5 client cycles a tile further out.
 * Returns the ticks until it lands.
 */
function fly(area, npc, player, flight) {
  const { Projectile } = Shared.core();
  const from = Projectile.centreOf(npc);
  const distance = from.getDistance(player.getLocation());
  let end = flight.end + 5 * distance;
  // The magic one (61 to 56 + 5 a tile) would land before it leaves up close: give it 10 a tile (#1862).
  if (end <= flight.start + 1) end = flight.start + 5 + 10 * distance;
  new Projectile(from, player.getLocation(), player, flight.id, flight.start, end, flight.startHeight, flight.endHeight, area)
    .withAngle(flight.angle)
    .withProgress(flight.progress)
    .sendProjectile();
  // A solo capture: 36 of 37 splats floor(end / 30) ticks on (#1862 chose the tick after).
  return Shared.landingTicks(end);
}

function roomOf(player) {
  const room = Raid.raidOf(player)?.roomAt(player.getLocation());
  return room instanceof MuttadileRoom ? room : null;
}

/** Their attacks: the small one's melee and ranged, the large one's stomp, ranged and magic. */
function muttadileCombat(api) {
  const { CombatMethod, CombatType } = api.core;
  return class MuttadileCombat extends CombatMethod {
    type() {
      return CombatType.RANGED;
    }

    /** Walking in to bite, 1, and not from a corner, so the core takes it beside; a spit reaches 10 (captures: 7 to 11 and more). */
    attackDistance(npc) {
      const room = npc.__coxRoom;
      if (!npc.__coxMelee || room?.raid.ticks < npc.__coxMeleeFrom) return REACH;
      const target = npc.getCombat().getTarget();
      return target && !room.reachableBy(npc, target) ? 0 : 1;
    }

    attackSpeed() {
      return 4;
    }

    canAttack(npc) {
      return !npc.__coxEating && !(npc.getId() === NPC.SUBMERGED && npc.getNpcTransformationId() !== NPC.LARGE);
    }

    start(npc, target) {
      const room = npc.__coxRoom;
      if (!(room instanceof MuttadileRoom) || !target?.isPlayer?.()) return;
      const player = target.getAsPlayer();
      const large = npc === room.large;
      // Its first attack, or the first after a meal, isn't chosen: melee if it can.
      const melee = npc.__coxMelee ?? true;
      npc.__coxMelee = null;
      npc.__coxAttackedAt = room.raid.ticks;
      if (melee && room.reachableBy(npc, player)) {
        if (large && Shared.random(0, 1) === 0) {
          // Its definition's max hit is the slam's (Wiki: 72, half again its melee).
          Shared.animate(npc, ANIM.STOMP);
          Shared.areaSound(room.raiders(), SOUND.SLAM, player.getLocation(), { delay: 30, range: 6 });
          const max = npc.getDefinition().getMaxHit();
          stomping = npc;
          for (const raider of room.raiders()) {
            if (room.reachableBy(npc, raider)) Shared.strike(npc, raider, "melee", max, 1, STOMP);
          }
          stomping = null;
        } else {
          Shared.animate(npc, ANIM.BITE);
          const max = large ? Math.floor((npc.getDefinition().getMaxHit() * 2) / 3) : npc.getDefinition().getMaxHit();
          // The bite's splat is on the tick of its animation, the slam's a tick on.
          Shared.strike(npc, player, "melee", max, 0);
        }
        return;
      }
      let style = "ranged";
      if (large) {
        if (!npc.__coxStyle || npc.__coxStyleLeft <= 0) {
          npc.__coxStyle = Shared.random(1, 5) <= 4 ? "ranged" : "magic";
          npc.__coxStyleLeft = 3;
        }
        npc.__coxStyleLeft--;
        style = npc.__coxStyle;
      }
      if (style === "ranged") {
        Shared.animate(npc, ANIM.RANGED);
        const delay = fly(room.map, npc, player, large ? FLIGHT.LARGE_SPIT : FLIGHT.SPIT);
        Shared.areaSound(room.raiders(), SOUND.SPIT, npc.getLocation(), { range: 10 });
        Shared.strike(npc, player, "ranged", Monsters.maxHitFor(npc, large ? BASE.LARGE_RANGED : BASE.SMALL_RANGED, Monsters.LEVELS.RANGED), delay, { prayerMultiplier: 1 / 3 });
        return;
      }
      Shared.animate(npc, ANIM.MAGIC);
      const delay = fly(room.map, npc, player, FLIGHT.MAGIC);
      Shared.areaSound(room.raiders(), SOUND.MAGIC, npc.getLocation(), { delay: 10, range: 10 });
      const max = Monsters.maxHitFor(npc, BASE.MAGIC, Monsters.LEVELS.MAGIC);
      Shared.strike(npc, player, "magic", max, delay, { prayerMultiplier: 1 / 3 });
      // Not on the Wiki (to check against a capture): the magic splashes anyone beside its path.
      const from = npc.getLocation();
      const to = player.getLocation();
      for (const raider of room.raiders()) {
        if (raider === player) continue;
        if (distanceToSegment(raider.getLocation(), from, to) <= 2) Shared.strike(npc, raider, "magic", max, delay, { prayerMultiplier: 1 / 3 });
      }
    }

    hits() {
      return [];
    }
  };
}

function distanceToSegment(point, a, b) {
  const ax = a.getX();
  const ay = a.getY();
  const dx = b.getX() - ax;
  const dy = b.getY() - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.getX() - ax) * dx + (point.getY() - ay) * dy) / length));
  return Math.max(Math.abs(point.getX() - (ax + t * dx)), Math.abs(point.getY() - (ay + t * dy)));
}

MuttadileRoom.prototype.reachableBy = function reachableBy(npc, player) {
  return Shared.besideFootprint(npc, player.getLocation());
};

function passTendrils(event) {
  const room = roomOf(event.player);
  if (!room) return false;
  room.passTendrils(event.player, event.object);
  return true;
}

function cutTree(event) {
  const room = event.npc?.__coxRoom;
  if (!(room instanceof MuttadileRoom)) return false;
  room.chop(event.player);
  return true;
}

module.exports = function registerCoxMuttadiles(api) {
  Shared.bind(api);
  api.registerNpcCombatMethodProvider([NPC.SUBMERGED, NPC.SMALL, NPC.LARGE], muttadileCombat(api), { singleton: true });
  Shared.onObjectIds(api, [OBJECT.TENDRILS], passTendrils);
  api.onNpcInteraction(MEAT_TREE_NAME, { Cut: cutTree });
  api.onCombatHitResolved(({ attacker, target }) => {
    const room = target?.__coxRoom;
    if (room instanceof MuttadileRoom && attacker?.isPlayer?.() && (target === room.small || target === room.large)) room.hitBy(target, attacker.getAsPlayer());
  });
  api.onCombatHitRoll((roll) => {
    if (stomping && roll.attacker === stomping) roll.forceAccurate = true;
  });
};

Object.assign(module.exports, { MuttadileRoom, chopChance, chopDamage, NPC, OBJECT, SMALL_TILES, FLIGHT });
