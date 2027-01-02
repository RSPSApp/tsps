"use strict";

/**
 * The Vanguards' room: three vanguards (melee, ranged, magic) burst from the ground and must be
 * worn down evenly; whenever one falls too far behind the others they all retreat into their
 * shells, swap places and heal.
 *
 * Wiki (Vanguard):
 * - They rise when a player comes near. Each attack is three: the melee one hits its target
 *   three times; the ranged and magic ones fire at their target and two tiles around it.
 *   Protection prayers reduce, not stop, the damage.
 * - A difference of more than 40% of their health (33.3% in parties of five or more) makes them
 *   shuffle at once and heal to full. Otherwise they shuffle every 20-36 ticks.
 * - In their shells they can't be attacked; damage dealt just before still counts, a fatal hit
 *   landing in the shell leaving 1 hitpoint.
 *   Shuffling, they drop their targets. Retreating into their shells restores drained stats.
 *   Max hits: melee 3 x 18, ranged and magic 22 (27 and 33 in Challenge Mode).
 * - Strategies: those in the shells' path take 3-6 every few ticks.
 * rsprox captures (recordings 843, 3285, 3389):
 * - Woken, the dormant three play 7428 and 5 ticks later become melee (7527), ranged (7528)
 *   and magic (7529) with their transitions 7438 / 7443 / 7433.
 * - Attacks every 4 ticks, the first 5 after standing up: melee 7441 (sound 3308, range 10);
 *   ranged 7446 (sound 239) with projectiles 1334, 1333 and 1332, the first locked on the target
 *   and the others up to 4 tiles round it (from 23 / 25 / 26 client cycles to 40 + 6 a tile
 *   from the target, angles 10 / 16 / 19, progress 96, heights 100 to 5), landing as gfx 305
 *   with sound 360 (range 8) after end / 30 ticks; magic 7436 (sound 3530) with three
 *   projectiles 1331 the same way (from 45 / 30 / 30 to 21 + 25 a tile, angles 60-62, heights
 *   150 to 5) landing as gfx 659 (10 cycles' delay) with sound 156. Impact sounds come 0, 3 and
 *   6 cycles apart.
 * - Their balance is checked every 2 ticks: past the Wiki's limit they shuffle on that tick.
 *   Short of it, from about half the limit (fitted: none at 16%, seen at 23%), a swirl shows
 *   on the healthiest (57) and the lowest (56).
 * - They fall into their shells (7442 / 7447 / 7437, walking form 7526) on one tick and stand
 *   up in their new roles, each a spot along from its own, all clockwise or all not, wherever
 *   the melee one had wandered to. On a timer they wait 3 ticks, step a tile and then run 2 a
 *   tick, up 9-10 ticks after falling; out of balance they walk at once, heal to full 4 ticks
 *   in (7431, heal hitsplats) and are up 11-13 ticks after (843, 3285, 3389 and a solo run
 *   replayed tick by tick). Fights before a timed shuffle lasted 15, 19, 23, 27, 31 or 35 ticks.
 * - A hit on its way as they fall in lands in full on the shell, up to 6 ticks later (843, 3285, 3389,
 *   930011 and 930012); clicking a shell attacks nothing and pays no XP.
 * - Dying: 7432; gone 3 ticks later with "As the Vanguard is slain by <name>, supplies are
 *   dropped for all."; the others fight on whatever the gap to the dead one (3389).
 * Tiles: the three spots and the exit crystal 30017 are checked for the west version (3389) and
 *   the east one (843, 3285), and the spots for the north one (the solo run).
 * Not on the Wiki (to check against a capture): the shells' trample every 3 ticks; the ranged
 *   one never moving out of turn; prayers letting a third through.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Books = require("./Books.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");
const Achievements = require("./CombatAchievements.ChambersOfXeric");

const FORM = { BURIED: 7525, SHELL: 7526, MELEE: 7527, RANGED: 7528, MAGIC: 7529 };
const CRYSTAL = 30017;
const STYLE = {
  [FORM.MELEE]: { rise: 7438, fall: 7442, attack: 7441, style: "melee", sound: 3308 },
  [FORM.RANGED]: {
    rise: 7443, fall: 7447, attack: 7446, style: "ranged", sound: 239,
    impact: { gfx: 305, gfxDelay: 0, sound: 360 },
    flights: [
      { id: 1334, start: 23, angle: 10 }, { id: 1333, start: 25, angle: 16 }, { id: 1332, start: 26, angle: 19 },
    ],
    end: 40, endPerTile: 6, progress: 96, startHeight: 25,
  },
  [FORM.MAGIC]: {
    rise: 7433, fall: 7437, attack: 7436, style: "magic", sound: 3530,
    impact: { gfx: 659, gfxDelay: 10, sound: 156 },
    flights: [
      { id: 1331, start: 45, angle: 60 }, { id: 1331, start: 30, angle: 61 }, { id: 1331, start: 30, angle: 62 },
    ],
    end: 21, endPerTile: 25, progress: 64, startHeight: 37,
  },
};
const ANIM = { RISE: 7428, HEAL: 7431 };
/**
 * Wiki (Vanguard, revision 15402259): combat XP +7.5% for the melee form in Normal and +12.5% in
 * Challenge Mode, +27.5% for the magic form in Normal. Each form is one id in both modes, whose
 * formula gives 12.5%, 20% and 25% there; the other forms and modes are the formula's
 * (docs/combat-xp-bonus.md). These are the Wiki's values for a solo raider with maxed combat stats and
 * hold at every party size, while the forms left to the formula grow with the party (in a Normal raid
 * scaled to five the melee form gives 7.5% here and 22.5% by the formula).
 */
const COMBAT_XP = { [FORM.MELEE]: { normal: 1.075, challenge: 1.125 }, [FORM.MAGIC]: { normal: 1.275 } };
/**
 * Fitted to two solo captures: with 180 hitpoints, 1 every 33 ticks gives 551 of 583 recorded health bars
 * (1 + floor(29 x hitpoints / most)) and has each of the five dead within a hitpoint of 0 as it dies; 32 and 34 do as well. An estimate, as is the same share for larger parties.
 */
const REGEN = { TICKS: 33, SHARE: 1 / 180 };
const SWIRL = { HIGH: 57, LOW: 56, FROM: 0.5 };
const TIMING = { BALANCE: 2, RISE: 5, FIRST_ATTACK: 5, HEAL: 4, STAND_UP_LATEST: 40, TRAMPLE: 3 };
/**
 * A timed shuffle waits 3 ticks, then a step and runs, up 9-10 ticks after falling; one out of balance walks from the
 * start and is up 11-13 ticks after. A fight lasts 3 ticks over a multiple of 4, 15 to 35, before a timed one.
 */
const SHUFFLE = { TIMED: { wait: 3, standUp: [9, 10] }, HEALING: { wait: 0, standUp: [11, 13] }, FIGHT: { from: 3, to: 8 } };
const TOGETHER_TICKS = Math.floor(10 / 0.6);

/** Cache tiles by version: the three spots' centres. */
const SPOTS = [
  [{ x: 3282, y: 5325 }, { x: 3277, y: 5333 }, { x: 3273, y: 5326 }],
  [{ x: 3317, y: 5330 }, { x: 3310, y: 5334 }, { x: 3309, y: 5325 }],
  [{ x: 3348, y: 5325 }, { x: 3342, y: 5332 }, { x: 3338, y: 5325 }],
];
const CRYSTAL_TILES = [{ x: 3267, y: 5327 }, { x: 3311, y: 5339 }, { x: 3350, y: 5328 }];

/** Back to base in every drainable combat stat. */
function restoreDrains(npc) {
  const { Skill } = Shared.core();
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC]) npc.setCurrentLevels(skill, npc.getMaxLevel(skill));
}

/**
 * How near a raider has to come before one goes for them. An estimate from the solo captures: unattacked, the ranged and
 * magic ones opened from up to 6 tiles (once 7) and stood idle at 7-10; the melee one is left at 4, which fits its
 * walking best.
 */
const AGGRO_RANGE = { [FORM.MELEE]: 4, [FORM.RANGED]: 6, [FORM.MAGIC]: 6 };
/**
 * How far off it keeps a raider it has gone for, and attacks from: the two that stand still 10 tiles (rsprox captures:
 * magic at 10, ranged at 8 and on a running raider at 10). The melee one walks after them, but fights nobody further
 * than LEASH tiles from its first tile.
 */
const KEEP_RANGE = { [FORM.MELEE]: Infinity, [FORM.RANGED]: 10, [FORM.MAGIC]: 10 };

/**
 * Three solo captures: no attack in 204 ticks with the raider more than 10 tiles from the tile it first stood on, its
 * south-west one, and all 34 attacks within it. Hit from out there it steps away (a step a hit: an estimate, as it
 * stood still at some and once walked on).
 */
const LEASH = 10;

/** Tiles from the nearest tile of a vanguard. */
function footprintDistance(npc, tile) {
  const at = npc.getLocation();
  const size = npc.getSize();
  const gap = (value, from) => Math.max(from - value, 0, value - (from + size - 1));
  return Math.max(gap(tile.getX(), at.getX()), gap(tile.getY(), at.getY()));
}

class VanguardRoom extends Raid.Room {
  constructor(raid, record) {
    super(raid, record);
    this.vanguards = [];
    this.stage = "buried";
  }

  load() {
    this.spots = SPOTS[this.record.variant].map((spot) => this.tile(spot.x - 1, spot.y - 1, 3));
    this.spots.forEach((spot, index) => {
      const vanguard = this.spawnNpc(FORM.BURIED, spot.clone());
      if (!vanguard) return;
      vanguard.__coxShell = true;
      vanguard.setFlag?.("combat:no-regen"); // theirs is regenerate()'s
      vanguard.__coxSpot = index;
      vanguard.__coxFirstTile = spot.clone();
      this.vanguards.push(vanguard);
    });
    this.blockExit(CRYSTAL_TILES, CRYSTAL);
  }

  /** Of the three's hitpoints, as in the other combat rooms. */
  living() {
    return this.vanguards.filter((npc) => npc.isRegistered() && npc.getHitpoints() > 0);
  }

  /** Wiki: 40% of their health apart (33.3% with five or more raiders). */
  balanceLimit() {
    return (this.raid.scale >= 5 ? 1 / 3 : 0.4) * Math.max(...this.living().map((npc) => npc.getMaxHitpoints()));
  }

  healthGap() {
    const health = this.living().map((npc) => npc.getHitpoints());
    return health.length < 2 ? 0 : Math.max(...health) - Math.min(...health);
  }

  unbalanced() {
    return this.healthGap() > this.balanceLimit();
  }

  tick() {
    if (this.stage === "buried") {
      if (this.raiders().some((player) => this.vanguards.some((npc) => player.getLocation().getDistance(npc.getLocation()) < 7))) this.rise();
      return;
    }
    if (this.raid.ticks % REGEN.TICKS === 0) this.regenerate();
    if (this.stage === "shuffling") this.walkOn();
    if (this.stage !== "fighting" || this.living().length === 0) return;
    for (const npc of this.living()) if (this.raid.ticks >= npc.__coxAttackFrom) this.watch(npc);
    if (this.raid.ticks % TIMING.BALANCE === 0) this.swirl();
    if (this.raid.ticks >= this.nextShuffle || (this.raid.ticks % TIMING.BALANCE === 0 && this.unbalanced())) this.shuffle();
  }

  regenerate() {
    for (const npc of this.living()) {
      const amount = Math.max(1, Math.round(npc.getMaxHitpoints() * REGEN.SHARE));
      npc.setHitpoints(Math.min(npc.getMaxHitpoints(), npc.getHitpoints() + amount));
    }
  }

  /** Each goes for the nearest raider who comes close, and lets go of one who gets too far off. */
  watch(npc) {
    if (!KEEP_RANGE[npc.__coxForm]) return;
    const combat = npc.getCombat();
    const target = combat.getTarget();
    if (target?.isPlayer?.() && this.beyondLeash(npc, target.getLocation())) {
      combat.reset();
      npc.getMovementQueue().reset();
      this.stepAway(npc, target.getLocation());
      return;
    }
    if (target) {
      if (target.isPlayer?.() && footprintDistance(npc, target.getLocation()) > KEEP_RANGE[npc.__coxForm]) combat.reset();
      return;
    }
    const near = this.raiders().filter((player) => player.getHitpoints() > 0 && footprintDistance(npc, player.getLocation()) <= AGGRO_RANGE[npc.__coxForm]
      && !this.beyondLeash(npc, player.getLocation()));
    near.sort((a, b) => footprintDistance(npc, a.getLocation()) - footprintDistance(npc, b.getLocation()));
    if (near.length) combat.attack(near[0]);
  }

  /** Too far from the melee one's first tile for it to fight. */
  beyondLeash(npc, at) {
    return npc.__coxForm === FORM.MELEE && npc.__coxFirstTile.getDistance(at) > LEASH;
  }

  /** A tile straight away from them, if the way is clear. */
  stepAway(npc, from) {
    const { RegionManager } = Shared.core();
    const at = npc.getLocation();
    const next = at.transform(Math.sign(at.getX() - from.getX()), Math.sign(at.getY() - from.getY()));
    if (next.equals(at) || !RegionManager.canMovestart(at, next, npc.getSize(), npc.getSize(), this.map)) return;
    npc.getMovementQueue().addSteps(next);
  }

  /** They stir (7428) and 5 ticks later take their roles. */
  rise() {
    this.stage = "rising";
    const forms = Shared.shuffle([FORM.MELEE, FORM.RANGED, FORM.MAGIC]);
    this.vanguards.forEach((npc, index) => {
      Shared.animate(npc, ANIM.RISE);
      npc.__coxForm = forms[index];
      Monsters.restat(npc, npc.__coxForm, this.raid.scaling);
      npc.setCombatXpMultiplier(COMBAT_XP[npc.__coxForm]?.[this.raid.challenge ? "challenge" : "normal"] ?? null);
    });
    Shared.later(this.raid, TIMING.RISE, () => {
      for (const npc of this.living()) {
        npc.setNpcTransformationId(npc.__coxForm);
        Shared.animate(npc, STYLE[npc.__coxForm].rise);
      }
      this.standUp();
    });
  }

  /** Only the melee one walks to its target; the others fight from their spots. */
  standUp() {
    for (const npc of this.living()) {
      npc.__coxShell = false;
      npc.setFlag("combat:no-retaliate", false);
      // Only its walk in the shell goes through walls (Shared.walkStraight).
      npc.setFlag("movement:ignore-clipping", false);
      npc.getMovementQueue().setScriptedRun(false);
      npc.getMovementQueue().setBlockMovement(npc.__coxForm !== FORM.MELEE);
      npc.__coxAttackFrom = this.raid.ticks + TIMING.FIRST_ATTACK;
    }
    this.stage = "fighting";
    this.nextShuffle = this.raid.ticks + 3 + 4 * Shared.random(SHUFFLE.FIGHT.from, SHUFFLE.FIGHT.to);
  }

  /** Near the limit, a swirl on the healthiest and on the lowest. */
  swirl() {
    if (this.healthGap() < this.balanceLimit() * SWIRL.FROM) return;
    const living = this.living();
    const health = living.map((npc) => npc.getHitpoints());
    const highest = Math.max(...health);
    living.filter((npc) => npc.getHitpoints() === highest).forEach((npc) => npc.performGraphic(Shared.gfx(SWIRL.HIGH)));
    living[health.indexOf(Math.min(...health))].performGraphic(Shared.gfx(SWIRL.LOW));
  }

  /** Into their shells on one tick, drains restored (Wiki); each goes to the next spot; the unbalanced heal to full. */
  shuffle() {
    const heal = this.unbalanced();
    this.stage = "shuffling";
    const clockwise = Shared.random(0, 1) === 0;
    for (const npc of this.living()) {
      npc.__coxShell = true;
      npc.setFlag("combat:no-retaliate");
      npc.getCombat().reset();
      Shared.animate(npc, STYLE[npc.__coxForm].fall);
      npc.setNpcTransformationId(FORM.SHELL);
      restoreDrains(npc);
      npc.__coxSpot = (npc.__coxSpot + (clockwise ? 1 : 2)) % 3;
      // It stops where it is until it sets off.
      npc.getMovementQueue().reset();
    }
    if (heal) {
      this.resetHealth = true;
      Shared.later(this.raid, TIMING.HEAL, () => {
        for (const npc of this.living()) {
          Shared.animate(npc, ANIM.HEAL);
          Shared.healSplat(npc, npc.getMaxHitpoints() - npc.getHitpoints());
        }
      });
    }
    const kind = heal ? SHUFFLE.HEALING : SHUFFLE.TIMED;
    this.setOff = this.raid.ticks + kind.wait;
    this.runs = !heal;
    this.standFrom = this.raid.ticks + Shared.random(...kind.standUp);
    this.standBy = this.raid.ticks + TIMING.STAND_UP_LATEST;
  }

  /**
   * On to their spots, and up once all are there (Strategies): two of them are 10 tiles apart, walked in 10 ticks (843
   * t772-782); a melee one lured far off takes longer. The latest they stand up is ours, for one that can't walk.
   */
  walkOn() {
    let there = true;
    for (const npc of this.living()) {
      const spot = this.spots[npc.__coxSpot];
      if (npc.getLocation().equals(spot)) continue;
      there = false;
      // A hit from just before the shell can still turn it to its attacker, which stops its walk: it lets go and walks on.
      if (npc.getCombat().getTarget()) npc.getCombat().reset();
      if (this.raid.ticks < this.setOff) continue;
      // A step first, then running.
      npc.getMovementQueue().setScriptedRun(this.runs && this.raid.ticks > this.setOff);
      if (!npc.getMovementQueue().isMovings()) Shared.walkStraight(npc, spot);
    }
    if (this.raid.ticks < (there ? this.standFrom : this.standBy)) return;
    for (const npc of this.living()) {
      npc.setNpcTransformationId(npc.__coxForm);
      Shared.animate(npc, STYLE[npc.__coxForm].rise);
    }
    this.standUp();
  }

  /** In its shell; what was on its way when it fell in still counts. */
  immune(npc) {
    return this.vanguards.includes(npc) && npc.__coxShell === true;
  }

  /** In its shell too; out of it they land (239/930012 t1071-1072). */
  blocksRebounds(npc) {
    return this.immune(npc);
  }

  /** A fatal hit in the shell leaves 1. */
  beforeNpcDeath(npc) {
    if (!this.vanguards.includes(npc) || !npc.__coxShell) return false;
    npc.setHitpoints(1);
    return true;
  }

  /** One gone: the supplies' message; the last, the exit and the Combat Achievements. */
  onNpcDeath(npc, killer) {
    if (!this.vanguards.includes(npc)) return;
    if (killer) {
      for (const player of this.raid.players) Shared.raidMessage(player, `As the Vanguard is slain by ${Shared.displayName(killer)}, supplies are dropped for all.`);
    }
    this.firstDeathTick ??= this.raid.ticks;
    if (this.living().filter((other) => other !== npc).length > 0) return;
    const crystal = this.exitCrystal;
    this.clearExit();
    // With the crystal gone (Room.clearExit).
    if (crystal) Shared.later(this.raid, 4, () => Books.leaveBook(this, Books.BOOKS.VANGUARDS, crystal.getLocation().clone().add(1, 1), 0));
    const raiders = this.raiders();
    if (this.raid.ticks - this.firstDeathTick <= TOGETHER_TICKS) Achievements.complete(raiders, "Together We'll Fall");
    if (!this.resetHealth) Achievements.complete(raiders, "Perfectly Balanced");
  }

  /** Strategies: 3-6 every few ticks in their path. */
  shellsTrample() {
    if (this.raid.ticks % TIMING.TRAMPLE !== 0) return;
    for (const npc of this.living()) {
      if (!npc.__coxShell || !npc.getMovementQueue().isMovings()) continue;
      const at = npc.getLocation();
      for (const player of this.raiders()) {
        const x = player.getLocation().getX() - at.getX();
        const y = player.getLocation().getY() - at.getY();
        if (x >= 0 && x < 3 && y >= 0 && y < 3) Shared.bossHit(player, Shared.random(3, 6));
      }
    }
  }

  /** Three tiles: the target's and two free ones within 4 of it. */
  volleyTiles(npc, target) {
    const { Location, RegionManager } = Shared.core();
    const at = target.getLocation();
    const tiles = [at.clone()];
    for (let tries = 0; tries < 50 && tiles.length < 3; tries++) {
      const tile = new Location(at.getX() + Shared.random(-4, 4), at.getY() + Shared.random(-4, 4), at.getZ());
      if (tiles.some((other) => other.equals(tile)) || RegionManager.blocked(tile, this.map)) continue;
      const inside = tile.getX() >= npc.getLocation().getX() && tile.getX() < npc.getLocation().getX() + 3
        && tile.getY() >= npc.getLocation().getY() && tile.getY() < npc.getLocation().getY() + 3;
      if (!inside) tiles.push(tile);
    }
    return tiles;
  }

  attack(npc, target) {
    const form = STYLE[npc.__coxForm];
    if (!form) return;
    const max = npc.getDefinition().getMaxHit();
    Shared.animate(npc, form.attack);
    Shared.areaSound(this.raiders(), form.sound, npc.getLocation(), { range: 10 });
    if (npc.__coxForm === FORM.MELEE) {
      for (let i = 0; i < 3; i++) Shared.strike(npc, target, "melee", max, 0, { prayerMultiplier: 1 / 3 });
      return;
    }
    const { Projectile } = Shared.core();
    const from = Projectile.centreOf(npc);
    const tiles = this.volleyTiles(npc, target);
    const end = form.end + form.endPerTile * from.getDistance(target.getLocation());
    tiles.forEach((tile, index) => {
      const flight = form.flights[index % form.flights.length];
      // Up close the magic's 21 + 25 a tile ends before its 45 start: 10 a tile from then instead (#1862).
      const flightEnd = end > flight.start + 1 ? end : flight.start + 5 + 10 * from.getDistance(tile);
      new Projectile(from, tile, index === 0 ? target : null, flight.id, flight.start, flightEnd, form.startHeight, 1, this.map)
        .withAngle(flight.angle)
        .withProgress(form.progress)
        .sendProjectile();
      const hitIn = Shared.landingTicks(flightEnd);
      for (const player of this.raiders()) {
        if (player.getLocation().equals(tile)) Shared.strike(npc, player, form.style, max, hitIn, { prayerMultiplier: 1 / 3 });
      }
      // The target's impact goes out with the shot, delayed by its flight; the other two's on the tick they land.
      if (index === 0) {
        target.performGraphic(Shared.gfx(form.impact.gfx, { delay: flightEnd }));
        Shared.areaSound(this.raiders(), form.impact.sound, tile, { delay: flightEnd, range: 8 });
        return;
      }
      Shared.later(this.raid, hitIn, () => {
        Shared.graphicAt(this.raiders(), form.impact.gfx, tile, { delay: form.impact.gfxDelay });
        Shared.areaSound(this.raiders(), form.impact.sound, tile, { delay: index * 3, range: 8 });
      });
    });
  }
}

Raid.registerRoom("VANGUARD", VanguardRoom);

Raid.onTick(function vanguardsTrample(raid) {
  for (const room of raid.rooms) if (room instanceof VanguardRoom && room.stage === "shuffling") room.shellsTrample();
});

function vanguardCombat(api) {
  const { CombatMethod, CombatType } = api.core;
  return class VanguardCombat extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    attackDistance(npc) {
      return npc.__coxForm === FORM.MELEE ? 1 : KEEP_RANGE[npc.__coxForm];
    }

    attackSpeed() {
      return 4;
    }

    canAttack(npc, target) {
      if (target && npc.__coxRoom?.beyondLeash?.(npc, target.getLocation())) return false;
      return !npc.__coxShell && npc.__coxRoom?.raid.ticks >= npc.__coxAttackFrom;
    }

    start(npc, target) {
      const room = npc.__coxRoom;
      if (room instanceof VanguardRoom && target?.isPlayer?.()) room.attack(npc, target.getAsPlayer());
    }

    hits() {
      return [];
    }
  };
}

/** Nobody attacks a vanguard in its shell. */
function inItsShell(event) {
  const target = event.target;
  if (!target?.__coxShell || !(target.__coxRoom instanceof VanguardRoom) || !event.attacker?.isPlayer?.()) return;
  event.allow = false;
}

module.exports = function registerCoxVanguards(api) {
  Shared.bind(api);
  Raid.onRaidArea("canAttack", inItsShell);
  api.registerNpcCombatMethodProvider(Object.values(FORM), vanguardCombat(api));
};

Object.assign(module.exports, { VanguardRoom, FORM, CRYSTAL, SPOTS, ANIM, inItsShell });
