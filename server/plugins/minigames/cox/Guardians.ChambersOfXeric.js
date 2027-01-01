"use strict";

/**
 * The Guardians' room: two stone guardians either side of the way on, harmed only by pickaxes;
 * whoever tries to slip between them is knocked back.
 *
 * Wiki (Guardian (Chambers of Xeric); Chambers of Xeric, Gaining points):
 * - Only pickaxes hurt them, by their own melee attacks and not a spell cast with one worn, the damage times (50 + Mining + the pickaxe's level) / 150, the
 *   pickaxe's level counting no higher than a dragon pickaxe's.
 * - Hitpoints: 151 x (1 + team / 2) + average Mining x team.
 * - Melee (max 20, 33 in Challenge Mode; attack speed 4), and now and then a stomp hitting a 3x3
 *   for moderate to heavy damage. Both are the Wiki's max hit for the mode: the shared scaling
 *   gives it (20 Normal, 33 Challenge Mode), grown with the scaled Strength.
 * - Stepping between them gets you knocked back for moderate damage, and some points.
 * - 3-5 each of buchu, noxifer and golpar seeds from each. Challenge Mode hitpoints 375 (+50%).
 * rsprox captures (recordings 820, 3282, 3389, 930011, 930012):
 * - Each looks round every 4 or 5 ticks, on a clock of its own that never waits for anyone, and strikes whoever it then
 *   finds. Counted by their sounds (the block animation, 430, hides a stomp's on the same tick: 62 of them), a guardian
 *   struck 4 or 5 ticks after its last 236 times (115 and 121), and never later with a raider always beside it. Nothing
 *   recorded tells a 4 from a 5. A raider who steps up and away between two looks is missed:
 *   stepping beside one for a single tick, 83 times in a later solo capture, drew 18 attacks (one look in 4 or 5: 18), none
 *   of them on the 17 steps taken 7 ticks after a strike.
 * - They only attack a raider on one of the eight tiles along their sides (never a diagonal), as that raider stood the
 *   tick before, stomps included. So stepping back after a hit draws either nothing or one attack on the tile just
 *   left, and a stomp's rock can be stepped away from.
 * - The gap is two tiles deep. Someone on its far row (variants 1 and 2 checked) is dealt with at the next look, not on
 *   arriving: after 4 ticks (3282 t6453-6457), 2 (820 t4233-4235) and 5 (820 t1685-1690). Every living guardian strikes
 *   the row on that tick (2 of 2 with both up), each by a sweep or a stomp, and looks again 4 or 5 ticks later.
 *   A sweep (440, sound 2524, range 4, on the far row beside it) throws the raider a tile back to the near row (exact
 *   move over 10 client cycles, anim 1258, facing the way they are thrown) with a hit (seen: 5, 7, 12, 15) and 40 points
 *   from each that swept. A stomp there drops its rock on the far row beside it, its sound (range 4) on that tile, and
 *   throws nobody: at 820 t4235 one swept and one stomped, for one hit.
 * - Melee: 1203 with sound 2533 (range 6), landing that tick on everyone beside the guardian (820: 39 of the 41 swings
 *   with two or more there; Strategies: "a cleaving melee attack"). Stomp (about 1 in 2: 132 of 288 attacks by sound): 4278 and sound 3188 (range 6); a rock falls (projectile 645 from a
 *   tile beside its target, 15 to 30 cycles, from height 900 to 25) as gfx 305 (30 cycles' delay),
 *   landing the next tick with sound 360 (range 6) on the 3x3 around the tile straight out from
 *   the guardian towards its target: the target's own tile if beside it, otherwise the nearest
 *   tile that is.
 * - Crumbling: 836 with sound 977 (range 6); 2 ticks later the guardian turns to its remains (id
 *   + 2) with "The Stone Guardian slain by <name> dropped seeds for all." and the seeds on the
 *   far row beside it; with both down, the gap opens 3 ticks after the second.
 * - The 7570 stands on the first of each room's guardian tiles. Tiles fitted in all five
 *   recordings (variant 1 turned 1 and 3, variant 2 unturned), the blockers past the far row on the way
 *   on. No capture has variant 0.
 * - Solo totals of 220 at Mining 68 and 377 at 99 in Challenge Mode: a hitpoint over the Wiki's
 *   formula each time, which is kept here. Challenge Mode's +50% holds.
 * Not on the Wiki and not in any capture: knock-back damage (each guardian 0-15); the stomp's base (the
 *   Wiki's max hit too, so 20 Normal and 33 Challenge Mode, where the captures saw a stomp of 29
 *   at solo Challenge Mode).
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");
const Achievements = require("./CombatAchievements.ChambersOfXeric");

const NPC = { GUARDIANS: [7570, 7569] };
const OBJECT = { BLOCKER: 26209 };
const BASE = { MELEE: 20, STOMP: 20 };
const ANIM = { ATTACK: 1203, STOMP: 4278, SWEEP: 440, KNOCKED: 1258, CRUMBLE: 836 };
const SOUND = { SWEEP: 2524, ATTACK: 2533, STOMP: 3188, STOMP_HIT: 360, CRUMBLE: 977 };
const DRAGON_PICKAXE_LEVEL = 61;
const LOOK_TICKS = [4, 5];
const SOUND_RANGE = { ATTACK: 6, FAR_ROW: 4 };
/**
 * Wiki (Gaining points): the knock-back's points have a cap of their own that grows with the raiders, "but the exact
 * formula is not currently known". Ours: ten knock-backs from both for each raider.
 */
/** 40 in the one rev 243 capture; 38 in the rev 234 ones, all on Grid Master worlds. The cap is ours (20 throws a raider). */
const KNOCK_BACK = { POINTS: 40, MAX: 15, CAP_PER_RAIDER: 800 };
/** Noxifer, golpar and buchu seeds. */
const SEEDS = [20903, 20906, 20909];
const SEEDS_EACH = { MIN: 3, MAX: 5 };

/** Cache tiles by version: the two guardians, then the gap's far row. */
const GUARDIAN_TILES = [
  [{ x: 3276, y: 5265 }, { x: 3276, y: 5269 }, { x: 3276, y: 5267 }, { x: 3276, y: 5268 }],
  [{ x: 3312, y: 5271 }, { x: 3308, y: 5271 }, { x: 3310, y: 5272 }, { x: 3311, y: 5272 }],
  [{ x: 3344, y: 5268 }, { x: 3344, y: 5272 }, { x: 3345, y: 5271 }, { x: 3345, y: 5270 }],
];
/** Past the far row, the same order. */
const BLOCKED_TILES = [[{ x: 3275, y: 5267 }, { x: 3275, y: 5268 }], [{ x: 3310, y: 5273 }, { x: 3311, y: 5273 }], [{ x: 3346, y: 5271 }, { x: 3346, y: 5270 }]];

/** Wiki: 151 x (1 + team / 2) + average Mining x team. */
function guardianHitpoints(team, averageMining, challenge) {
  const hitpoints = 151 * (1 + Math.floor(team / 2)) + Math.floor(averageMining) * team;
  return challenge ? Math.floor(hitpoints * 1.5) : hitpoints;
}

/**
 * Wiki: (50 + Mining + pickaxe level, at most a dragon pickaxe's) / 150; 0 without a pickaxe, or for a `hit` that isn't
 * the pickaxe's own ("all other sources of damage will not count"): a spell cast or a missile that lands while one is worn.
 */
function pickaxeFactor(player, hit) {
  const { CombatType, Equipment } = Shared.core();
  if (hit && hit.getCombatType() !== CombatType.MELEE) return 0;
  const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.();
  // Any pickaxe Mining knows (crystal, 3rd age, trailblazer...), by the level it needs.
  const request = { itemId: weapon, pickaxe: null };
  Shared.api().emitCustomEvent("mining:pickaxe", request);
  let pickaxe = request.pickaxe;
  // Barbarian Gathering's empty hands punch as a dragon pickaxe or better (Wiki): content's stand-in ("mining:tool").
  if (!pickaxe && !(weapon > 0)) {
    const hands = { player, pickaxes: require("../../skills/Mining.plugin").PICKAXES, pickaxe: null };
    Shared.api().emitCustomEvent("mining:tool", hands);
    pickaxe = hands.pickaxe && { rank: DRAGON_PICKAXE_LEVEL };
  }
  if (!pickaxe) return 0;
  return (50 + Shared.level(player, "MINING") + Math.min(pickaxe.rank ?? pickaxe.requiredLevel ?? 1, DRAGON_PICKAXE_LEVEL)) / 150;
}

/** The shared scaling's max hit for this NPC's mode and scale (Wiki: 20 Normal, 33 Challenge Mode). */
function maxHitOf(npc) {
  const scaled = npc.getDefinition?.().getMaxHit?.() ?? 0;
  return scaled > 0 ? scaled : Monsters.maxHitFor(npc, BASE.MELEE, Monsters.LEVELS.STRENGTH);
}

class GuardiansRoom extends Raid.Room {
  constructor(raid, record) {
    super(raid, record);
    this.guardians = [];
    this.blockers = [];
    this.hitByRocks = new Set();
    this.knockBackPoints = 0;
  }

  load() {
    this.knockBackPoints = KNOCK_BACK.CAP_PER_RAIDER * this.raid.teamSize;
    const variant = this.record.variant;
    const tiles = GUARDIAN_TILES[variant];
    const scaling = this.raid.scaling ?? this.raid.scalingInputs();
    const hitpoints = Math.floor(guardianHitpoints(scaling.size, scaling.averageMining, scaling.challenge) * (scaling.buffs?.hitpoints ?? 1));
    this.behind = [this.tile(tiles[2].x, tiles[2].y), this.tile(tiles[3].x, tiles[3].y)];
    for (let i = 0; i < 2; i++) {
      const guardian = this.spawnNpc(NPC.GUARDIANS[i], this.tile(tiles[i].x, tiles[i].y, 2));
      if (!guardian) continue;
      guardian.setMaxHitpoints(hitpoints);
      guardian.setHitpoints(hitpoints);
      guardian.getMovementQueue().setBlockMovement?.(true);
      // They never turn to whom they fight: each keeps its angle.
      guardian.setFlag?.("combat:keep-facing");
      // Its attacks are the room's (hunt), so a hit gives it no target.
      guardian.setFlag?.("combat:no-retaliate");
      this.guardians.push(guardian);
    }
    const { GameObject, ObjectManager } = Shared.core();
    this.blocked = BLOCKED_TILES[variant].map((spot) => this.tile(spot.x, spot.y));
    this.blockers = this.blocked.map((tile) => {
      const blocker = new GameObject(OBJECT.BLOCKER, tile, 10, 0, this.map);
      ObjectManager.register(blocker, true);
      return blocker;
    });
    this.faceTheApproach();
  }

  /**
   * rsprox captures (820, 3282, 3389): each holds a face angle towards the way in, turned a little inwards: 418-435
   * and 558-568 about west, 1443 and 1593 about east. Ours: at a point 8 tiles out from between them.
   */
  faceTheApproach() {
    if (this.guardians.length < 2) return;
    const out = { x: Math.sign(this.behind[0].getX() - this.blocked[0].getX()), y: Math.sign(this.behind[0].getY() - this.blocked[0].getY()) };
    const centre = (npc) => ({ x: npc.getLocation().getX() + 0.5, y: npc.getLocation().getY() + 0.5 });
    const [a, b] = this.guardians.map(centre);
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const { NPC: CoreNpc } = Shared.core();
    this.guardians.forEach((npc) => {
      const at = centre(npc);
      npc.setFaceAngle(CoreNpc.travelAngle(out.x * 8 - (at.x - middle.x), out.y * 8 - (at.y - middle.y)));
    });
  }

  living() {
    // A crumbled guardian stays registered at 1 hitpoint until it goes; it no longer sweeps.
    return this.guardians.filter((npc) => npc.isRegistered() && npc.getHitpoints() > 0 && !npc.__coxCrumbled);
  }

  /**
   * Each looks round on a clock of its own, every 4 or 5 ticks: whoever it then finds beside it, unprovoked or not,
   * draws one attack, and anyone on the far row a strike from them all.
   */
  hunt() {
    for (const npc of this.living()) {
      if (this.raid.ticks < (npc.__coxLooksAt ?? 0)) continue;
      this.lookAgain(npc);
      // Rooms tick before players move, so this is where they stood the tick before.
      if (this.onFarRow().length > 0) return this.strikeFarRow();
      const near = this.raiders().filter((player) => player.getHitpoints() > 0 && this.adjacent(npc, player));
      if (near.length) this.attack(npc, Shared.randomOf(near));
    }
    return undefined;
  }

  lookAgain(npc) {
    npc.__coxLooksAt = this.raid.ticks + Shared.random(...LOOK_TICKS);
  }

  tick() {
    if (!this.completed) this.hunt();
  }

  farIndex(player) {
    return this.behind.findIndex((tile) => tile.equals(player.getLocation()));
  }

  onFarRow() {
    return this.raiders().filter((player) => player.getHitpoints() > 0 && !player.__coxBalancing && this.farIndex(player) >= 0);
  }

  /** All of them strike the far row on one tick, each with a sweep, which throws back whoever is there, or a rock. */
  strikeFarRow() {
    const caught = this.onFarRow();
    const sweeping = [];
    for (const npc of this.living()) {
      this.lookAgain(npc);
      const at = this.farTileBy(npc);
      if (this.stomps()) {
        this.dropRock(npc, at, { from: at, range: SOUND_RANGE.FAR_ROW });
        continue;
      }
      sweeping.push(npc);
      npc.setPositionToFace(caught[0].getLocation());
      Shared.animate(npc, ANIM.SWEEP);
      Shared.areaSound(this.raiders(), SOUND.SWEEP, at, { range: SOUND_RANGE.FAR_ROW });
    }
    for (const player of caught) this.knockBack(player, this.farIndex(player), sweeping);
  }

  /** A stomp or a swing: about even (132 stomps in 288 attacks). */
  stomps() {
    return Shared.random(0, 1) === 1;
  }

  /** The far row's tile beside a guardian: where its sweep sounds and its seeds land. */
  farTileBy(npc) {
    const at = npc.getLocation();
    return [...this.behind].sort((a, b) => a.getDistance(at) - b.getDistance(at))[0];
  }

  /** Swept off the far row: thrown a tile back to the near row, a hit and 40 points from each that swept. */
  knockBack(player, index, sweeping = this.living()) {
    if (sweeping.length === 0) return;
    const at = player.getLocation();
    const past = this.blocked[index];
    const dx = Math.sign(at.getX() - past.getX());
    const dy = Math.sign(at.getY() - past.getY());
    // Facing the way they are thrown (rsprox 3282 t6457, 820 t1690/t4235). Indexes: north, east, south, west.
    const direction = dx > 0 ? 1 : dx < 0 ? 3 : dy > 0 ? 0 : 2;
    const { ForceMovement, ForceMovementTask, Location, TaskManager } = Shared.core();
    player.getMovementQueue().reset();
    TaskManager.submit(new ForceMovementTask(player, 1,
      new ForceMovement(at.clone(), new Location(dx, dy), 0, 10, direction, ANIM.KNOCKED)));
    for (let i = 0; i < sweeping.length; i++) {
      Shared.bossHit(player, Shared.random(0, KNOCK_BACK.MAX));
      const points = Math.min(KNOCK_BACK.POINTS, this.knockBackPoints);
      this.knockBackPoints -= points;
      this.raid.addPoints(player, points);
    }
  }

  /** Where a stomp's rock falls: the target's tile if beside the guardian, else the nearest tile that is. */
  stompTile(npc, player) {
    const { Location } = Shared.core();
    const at = npc.getLocation();
    const px = player.getLocation().getX();
    const py = player.getLocation().getY();
    const inX = Math.min(Math.max(px, at.getX()), at.getX() + 1);
    const inY = Math.min(Math.max(py, at.getY()), at.getY() + 1);
    if (py < at.getY()) return new Location(inX, at.getY() - 1, at.getZ());
    if (py > at.getY() + 1) return new Location(inX, at.getY() + 2, at.getZ());
    return new Location(px < at.getX() ? at.getX() - 1 : at.getX() + 2, inY, at.getZ());
  }

  stomp(npc, player) {
    this.dropRock(npc, this.stompTile(npc, player), { from: npc.getLocation(), range: SOUND_RANGE.ATTACK });
  }

  /** A stomp and its rock on `at`, landing the next tick; the stomp sounds from `sound.from`. */
  dropRock(npc, at, sound) {
    Shared.animate(npc, ANIM.STOMP);
    const { Location, Projectile } = Shared.core();
    const from = new Location(at.getX() + Shared.random(-1, 1), at.getY() + Shared.random(-1, 1), at.getZ());
    new Projectile(from, at, null, 645, 15, 30, 225, 6, this.map).withAngle(0).withProgress(0).sendProjectile();
    Shared.areaSound(this.raiders(), SOUND.STOMP, sound.from, { range: sound.range });
    Shared.graphicAt(this.raiders(), 305, at, { delay: 30 });
    const max = maxHitOf(npc);
    Shared.later(this.raid, 1, () => {
      Shared.areaSound(this.raiders(), SOUND.STOMP_HIT, at, { range: 6 });
      for (const player of this.raiders()) {
        if (player.getLocation().getDistance(at) > 1) continue;
        if (Shared.bossHit(player, Shared.random(0, max)) > 0) this.hitByRocks.add(player);
      }
    });
  }

  adjacent(npc, player) {
    return Shared.besideFootprint(npc, player.getLocation(), 2);
  }

  /** The swing strikes everyone beside it, each by a roll and a prayer of their own; the rock falls by its target. */
  attack(npc, player) {
    if (!this.stomps()) {
      Shared.animate(npc, ANIM.ATTACK);
      Shared.areaSound(this.raiders(), SOUND.ATTACK, npc.getLocation(), { range: SOUND_RANGE.ATTACK });
      for (const raider of this.raiders()) {
        if (raider.getHitpoints() > 0 && this.adjacent(npc, raider)) Shared.strike(npc, raider, "melee", maxHitOf(npc), 0);
      }
      return;
    }
    this.stomp(npc, player);
  }

  /** Wiki: only pickaxes hurt them, so a burn doesn't either. */
  immune(npc, hit) {
    if (!this.guardians.includes(npc)) return false;
    const attacker = hit.getAttacker?.();
    return npc.__coxCrumbled === true || hit.isStatusDamage?.() === true || !attacker?.isPlayer?.() || pickaxeFactor(attacker.getAsPlayer(), hit) === 0;
  }

  /** Wiki: "all other sources of damage will not count"; a rebound is not the pickaxe's. */
  blocksRebounds(npc) {
    return this.guardians.includes(npc);
  }

  /** What lands once it has crumbled does nothing: its remains are kept at 1 hitpoint. */
  modifyHit(npc, hit) {
    if (!this.guardians.includes(npc) || (!npc.__coxCrumbled && hit.rolledResistance)) return;
    const factor = npc.__coxCrumbled ? 0 : this.resistance(npc, hit);
    if (factor === 1) return;
    hit.multiplyRolls(factor);
  }

  /** A pickaxe's scaling (Wiki: by Mining and the pickaxe), on the rolled hitsplats (Room.resistance). */
  resistance(npc, hit) {
    const attacker = hit.getAttacker?.();
    if (!this.guardians.includes(npc) || npc.__coxCrumbled || !attacker?.isPlayer?.()) return 1;
    return pickaxeFactor(attacker.getAsPlayer(), hit) || 1;
  }

  /** ::coxclear: the guardians go and the gap opens at once. */
  devFinish() {
    this.completed = true;
    for (const blocker of this.blockers) Shared.core().ObjectManager.deregister(blocker, true);
    this.blockers = [];
    this.cleanup();
  }

  /** They crumble (836) and 2 ticks later turn to their remains (id + 2); both down, the gap opens 3 ticks on. */
  beforeNpcDeath(npc) {
    if (!this.guardians.includes(npc) || npc.__coxCrumbled) return false;
    npc.__coxCrumbled = true;
    // Kept at 1 hitpoint so it stays; its bar shows empty, and no menu option till it is remains.
    npc.setHitpoints(1);
    npc.setDisplayedHealth({ current: 0, max: npc.getMaxHitpoints() });
    npc.setEnabledOps(0);
    const killer = npc.getCombat().getKiller(false);
    npc.getCombat().reset();
    Shared.animate(npc, ANIM.CRUMBLE);
    Shared.areaSound(this.raiders(), SOUND.CRUMBLE, npc.getLocation(), { range: 6 });
    if (killer && !this.hitByRocks.has(killer)) Achievements.complete(killer, "Dancing with Statues");
    Shared.later(this.raid, 2, () => {
      if (!npc.isRegistered()) return;
      npc.setNpcTransformationId(npc.getId() + 2);
      npc.setEnabledOps(31);
      this.dropSeeds(npc, killer);
      if (this.guardians.some((guardian) => !guardian.__coxCrumbled) || this.completed) return;
      this.completed = true;
      Shared.later(this.raid, 3, () => {
        for (const blocker of this.blockers) Shared.core().ObjectManager.deregister(blocker, true);
        this.blockers = [];
      });
    });
    return true;
  }

  /** Kept alive as its remains, a guardian's drop is the room's to make: on the far row beside it. */
  dropSeeds(npc, killer) {
    const owner = killer?.isRegistered?.() ? killer : this.raiders()[0];
    if (!owner) return;
    for (const player of this.raid.players) {
      Shared.raidMessage(player, `The Stone Guardian slain by ${Shared.displayName(owner)} dropped seeds for all.`);
    }
    const { Item, ItemOnGroundManager } = Shared.core();
    const tile = this.farTileBy(npc);
    for (const id of SEEDS) ItemOnGroundManager.registerLocation(owner, new Item(id, Shared.random(SEEDS_EACH.MIN, SEEDS_EACH.MAX)), tile, undefined, { public: true });
  }
}

Raid.registerRoom("GUARDIANS", GuardiansRoom);

function guardianCombat(api) {
  const { CombatMethod, CombatType } = api.core;
  return class GuardianCombat extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    /** Never the core's to start: the room attacks (GuardiansRoom.hunt). */
    canAttack() {
      return false;
    }

    hits() {
      return [];
    }
  };
}

/** "magic:thrall-attack": no thrall hurts a Guardian (its Wiki infobox: immunethrall = Yes). */
function thrallAttack(event) {
  const room = event.target?.__coxRoom;
  if (room instanceof GuardiansRoom && room.guardians.includes(event.target)) event.cancelled = true;
}

/**
 * "combat-special:missed-drain": the dragon warhammer still lowers a Guardian's Defence with the hit its immunity
 * makes a 0 (Wiki, Guardian, from Mod Ash: it "applies before the attack's damage roll is reduced to zero").
 */
function missedDrain(event) {
  const room = event.hit.getTarget().__coxRoom;
  if (event.specialId !== "dragon_warhammer" || !(room instanceof GuardiansRoom) || !room.guardians.includes(event.hit.getTarget())) return;
  if (event.hit.isAccurate() && event.hit.getBlockedDamage() > 0) event.fraction = event.drain;
}

/** Nothing attacks a crumbled guardian or its remains. */
function crumbled(event) {
  const target = event.target;
  if (target?.__coxCrumbled && target.__coxRoom instanceof GuardiansRoom && event.attacker?.isPlayer?.()) event.allow = false;
}

module.exports = function registerCoxGuardians(api) {
  Shared.bind(api);
  Raid.onRaidArea("canAttack", crumbled);
  api.onCustomEvent("combat-special:missed-drain", missedDrain);
  api.onCustomEvent("magic:thrall-attack", thrallAttack);
  api.registerNpcCombatMethodProvider(NPC.GUARDIANS, guardianCombat(api));
};

Object.assign(module.exports, { GuardiansRoom, guardianHitpoints, pickaxeFactor, maxHitOf, missedDrain, NPC, OBJECT, GUARDIAN_TILES, ROCK: 645 });
