"use strict";

/**
 * The Colosseum's nine enemy types.
 *
 * Wiki ("Fortis Colosseum/Strategies", Monsters): max hits, ranges and attack speeds below,
 * and each type's mechanics.
 * - The trio attack only from melee range, berserker first, then the seer, then the archer.
 *   They head for their own tile beside the player (berserker north, seer east, archer west),
 *   route around the pillars, run, pass through other NPCs, and skip a swing that comes while
 *   they are still moving. A player using the style one of them is weak to (magic on the
 *   berserker, ranged on the seer, melee on the archer) always hits it for their maximum.
 * - The jaguar strikes three times, each hit rolled on its own, all on the swing's tick.
 * - The Javelin Colossus throws a javelin into the air after every fifth attack; it homes to the
 *   player's tile at the end of the tick after the cast and comes down three ticks later.
 * - The Manticore charges three orbs - magic and ranged in either order, then melee - and throws
 *   them a tick apart, reading the prayer as each orb lands. After a volley the reload charge is
 *   at +4 and the next volley at +10.
 * RuneLite (the Fortis Colosseum plugin's LosLinks): the charged orbs are the orb projectiles'
 * spotanims held on the Manticore, several at once, appearing in throwing order.
 * - The Minotaur's damage lands a tick after its swing, and while not in melee range it heals
 *   eligible enemies in centre-to-centre range and line of sight to full.
 * Capture: the trio's and the shaman's animations, projectiles and graphics.
 * Offline_Scape (from its captures): the colossi's and the Manticore's animations,
 * projectiles and graphics, and the javelin landing 3 ticks after it is thrown.
 * RuneLite (gameval): the jaguar's attack, 10847.
 * Modifiers: Relentless raises every max hit (ModifierEffects.*); Mantimayhem doubles the
 * Manticore's orbs (I), envenoms when an orb is not prayed against (II) and throws the orbs in
 * any order (III), as the Wiki describes; Reentry's sand is in ColosseumHazards.
 */

const Shared = require("./Shared.Colosseum");
const Waves = require("./Waves.Colosseum");
const Effects = require("./ModifierEffects.Colosseum");
const Hazards = require("./Hazards.Colosseum");

const ENEMY = {
  berserker: { max: 29, speed: 6, range: 1, style: "MELEE", anim: 10856 },
  seer: { max: 12, speed: 6, range: 1, style: "MAGIC", anim: 10853, projectile: { id: 130, start: 10, end: 30, from: 172, to: 124, angle: 16, progress: 64 }, impact: { id: 131, height: 124 } },
  archer: { max: 14, speed: 6, range: 1, style: "RANGED", anim: 10850, projectile: { id: 9, start: 10, end: 30, from: 163, to: 146, angle: 15, progress: 64 } },
  shaman: {
    max: 27, speed: 5, range: 10, style: "MAGIC", anim: 10859, cast: { id: 1458, height: 92 },
    projectile: { id: 1459, start: 67, end: (d) => 67 + Math.max(13, 4 * d), from: 172, to: 146, angle: 14, progress: 32 },
    impact: { id: 1460, height: 124 },
    // Capture: a plain sound (synth_sound), not an area one, as the surge lands.
    sounds: [{ id: "SHAMAN_WATER_IMPACT" }],
  },
  // Capture (live, 41/41 jaguar swings: R1, R2, R3): all three hitsplats land ON the swing's
  // animation tick, so the jaguar hits with no delay at all, unlike every other melee enemy here.
  jaguar: { max: 47, speed: 5, range: 1, style: "MELEE", anim: 10847, hits: 3, hitDelay: 0 },
  javelin: {
    max: 48, speed: 5, range: 15, style: "RANGED", anim: 10892,
    projectile: { id: 2673, start: 58, end: 90, from: 200, to: 138, angle: 16, progress: 0 },
    // Capture: the javelin landing on the player, and the area impact sound at his tile (range 10).
    sounds: [{ id: "JAVELIN_HIT_PLAYER" }, { id: "JAVELIN_HIT", area: 10 }],
  },
  manticore: { speed: 10, range: 15 },
  // Capture (R1 66, R3 47, R9 18 = 131 casts): the flight is 8 cycles a tile
  // after a 26-cycle base, and it comes with an impact on the player - the sound 5774 (a plain
  // synth_sound whose own delay is the flight, 66 of 66) and,
  // three quarters of the time (45 of 66), the graphic 2254 in slot 2 at height 64, both on the last
  // tile's own delay. The flight is measured centre to centre.
  shockwave: {
    max: 56, speed: 5, range: 15, style: "MAGIC", anim: 10903,
    projectile: { id: 2520, start: 50, end: (d) => 50 + 8 * d + 26, from: 158, to: 100, angle: 0, progress: 40 },
    impact: { id: 2254, height: 64, slot: 2 },
    sounds: [{ id: "SHOCKWAVE_IMPACT" }],
  },
  // Capture (R3 t2396, t2401 - the only two live swings): the splat is one tick after the swing
  // animation (7 swings); the jaguar's splat is on the animation tick itself (41/41).
  minotaur: { max: 74, speed: 5, range: 1, style: "MELEE", anim: 10843, hitDelay: 1 },
};

/** The trio take their first swings a tick apart, after the 3 ticks every enemy waits on spawn. */
const SPAWN_ATTACK_DELAY = 3;
const TRIO_STAGGER = { berserker: 0, seer: 1, archer: 2 };

const JAVELIN = {
  artilleryEvery: 5, anim: 10893, fireGfx: 2676, shadowGfx: 1446, landingGfx: 2674, max: 40,
  /** The graphic's and the impact's own delays, in client cycles (capture). */
  fireGfxDelay: 60, impactGfxDelay: 30,
  /**
   * Capture (R1, every artillery): the javelin comes down three ticks after the throw (the
   * shadow and the falling-javelin graphics, both delayed 30); the falling whoosh (8356, the
   * artillery's own, not the ranged hit's 8348) is sent three ticks in with no delay; and the
   * impact is three ticks later again - the blast graphic (2265), the floor sound (8352, range
   * 15) and the damage all land on the sixth tick, on whoever is standing on the tile then.
   */
  aimTicks: 2, landTicks: 3, whooshTicks: 3, whooshDelay: 0, impactTicks: 6, blastGfx: 2265,
};
const MANTICORE = {
  chargeAnim: 10868, throwAnim: 10869,
  /** The three orb styles (Mantimayhem III can throw them in any order). */
  orbs: {
    MAGIC: { projectile: 2681, impact: 2682, max: 31 },
    RANGED: { projectile: 2683, impact: 2684, max: 36 },
    MELEE: { projectile: 2685, impact: 2686, max: 31 },
  },
  /**
   * The orbs float over it in throwing order at 300, 400 then 500 - the SLOT's height, whatever style
   * is in it, which is why Mantimayhem's shuffling does not change them (capture).
   */
  orbHeights: [300, 400, 500],
  /** The first orb appears this many ticks after the charge; the next two follow a tick apart. */
  orbAppearsAfter: 1,
  /**
   * The cycle, every step of it an attack of the engine's or a fixed delay after one: the spot (the
   * first attack, no orbs), the charge at the spot +4, the first volley at the charge +6 (the spot
   * +10, the attack speed), then the reload charge at the volley +4 and the next volley at the
   * volley +10. Every volley waits for the line (the engine's reach check) and retries each tick
   * (capture: first-volley gaps of 6, 11, 18, 32, 52, 71, 86, 92, 96 and 162 ticks after the
   * charge; R5 w5's reload held from 1441 to 1464); the charges never wait (see manticoreSpot).
   */
  chargeAfterSpot: 4, launchAfter: 6, reloadAfter: 4,
  /**
   * Capture (R1 w9): two manticores never volley onto the same tick - the second's volleys sit
   * exactly five behind the first's, volley after volley (2370/2380/... vs 2375/2385/...). Their
   * cycles are both ten ticks, so five is the phase: a launch is pushed to the first tick its
   * phase keeps, five after the other's volley.
   */
  volleyPhase: 5,
  /** Capture: each orb is one projectile (start 0, 30 cycles in flight), the first from progress 50. */
  orbTravel: 30, orbAngle: 127, orbEndHeight: 50,
  /** Mantimayhem I throws a second orb of each style; its own projectile and its own damage roll. */
  orbSecondStart: 5,
};
const MINOTAUR_HEAL = { range: 7, every: 5, anim: 10844, gfx: 444 };
const PROTECTION = { MAGIC: "PROTECT_FROM_MAGIC", RANGED: "PROTECT_FROM_MISSILES", MELEE: "PROTECT_FROM_MELEE" };
const ORB_ORDERS = {
  usual: [["MAGIC", "RANGED", "MELEE"], ["RANGED", "MAGIC", "MELEE"]],
  any: [
    ["MAGIC", "RANGED", "MELEE"], ["MAGIC", "MELEE", "RANGED"], ["RANGED", "MAGIC", "MELEE"],
    ["RANGED", "MELEE", "MAGIC"], ["MELEE", "MAGIC", "RANGED"], ["MELEE", "RANGED", "MAGIC"],
  ],
};
const TRIO_KINDS = new Set(["berserker", "seer", "archer"]);
const WEAKNESS = { berserker: "MAGIC", seer: "RANGED", archer: "MELEE" };
const RUN_STEPS = 2;

let classes = null;

function kindOf(id) {
  const I = Waves.ids();
  return {
    [I.berserker]: "berserker", [I.seer]: "seer", [I.archer]: "archer", [I.shaman]: "shaman",
    [I.jaguar]: "jaguar", [I.javelin]: "javelin", [I.manticore]: "manticore",
    [I.shockwave]: "shockwave", [I.minotaur]: "minotaur", [I.minotaurRouting]: "minotaur", [I.sol]: "sol",
  }[id] ?? null;
}

function maxHit(npc, base) {
  return base + Effects.maxHitBonus(npc.__colosseumRun);
}

function tierOf(npc, id) {
  return npc.__colosseumRun?.modifiers.tierOf(id) ?? 0;
}

/**
 * The gap a projectile's flight is measured over. Live measures it between the two **centres** - the
 * tiles a projectile is drawn from and to (`Projectile.centreOf`: the south-west corner plus
 * `(size - 1) >> 1`) - not from the shooter's corner: the Shockwave Colossus's 8-cycles-a-tile
 * flight is exact from its centre in 113 live casts (R1 66, R3 47) and 8 cycles short from the
 * corner. For a 1x1 shooter the two are the same, so the shaman's and the javelin's tuples do not
 * move.
 */
function distance(a, b) {
  const from = a.getLocation();
  const to = b.getLocation();
  const offset = (Math.max(1, a.getSize?.() ?? 1) - 1) >> 1;
  return Math.max(Math.abs(from.getX() + offset - to.getX()), Math.abs(from.getY() + offset - to.getY()));
}

function tileOf(entity) {
  const at = entity.getLocation();
  return { x: at.getX(), y: at.getY(), z: at.getZ?.() ?? 0 };
}

function cycle() {
  return Shared.core().World.getProcessCycle();
}

function build() {
  if (classes) return classes;
  const { Animation, CombatFactory, CombatMethod, CombatType, Graphic, PendingHit, Projectile } = Shared.core();

  const fire = (npc, target, projectile) => {
    const reach = distance(npc, target);
    const end = typeof projectile.end === "function" ? projectile.end(reach) : projectile.end ?? projectile.start;
    // The from/to heights are quarter-units read off the wire; createProjectile's heights are
    // tile units (PacketSender multiplies by four), so the capture values go in divided.
    let shot = Projectile.createProjectile(npc, target, projectile.id, projectile.start, end, projectile.from / 4, projectile.to / 4);
    if (projectile.angle != null) shot.withAngle?.(projectile.angle);
    if (projectile.progress != null) shot.withProgress?.(projectile.progress);
    shot.sendProjectile();
    return end;
  };
  const ticksFor = (cycles) => Math.max(1, Math.ceil(cycles / 30));
  // Graphic's constructor reads a height of 0-2 as a priority, so set the fields directly.
  const gfx = (id, delay = 0, height = 0) => Object.assign(new Graphic(id), { delay, height });

  /** One style, one projectile (or none), one roll of damage per hit. */
  class EnemyMethod extends CombatMethod {
    constructor(kind) {
      super();
      this.kind = kind;
      this.def = ENEMY[kind];
      this.stance = CombatType[this.def.style ?? "MELEE"];
      this.hitDelay = 1;
    }

    type() {
      return this.stance;
    }

    attackSpeed() {
      return this.def.speed;
    }

    attackDistance() {
      return this.def.range;
    }

    start(npc, target) {
      npc.performAnimation(new Animation(this.def.anim));
      // The next swing's due tick: a later skip (below) waits a full cycle from THIS, not from
      // the tick the skip is noticed, so the trio's spawn-staggered phases survive the run-in
      // (capture: live's three never collapse onto one tick - R1 w6 mage 828/archer 829,
      // w8 mage 1458/archer 1459).
      npc.__colosseumSwingDue = cycle() + this.attackSpeed(npc);
      if (this.def.cast) npc.performGraphic(gfx(this.def.cast.id, 0, this.def.cast.height));
      this.hitDelay = this.def.hitDelay ?? 1;
      if (!this.def.projectile) return;
      const end = fire(npc, target, this.def.projectile);
      this.hitDelay = ticksFor(end);
      if (this.def.impact) {
        const graphic = gfx(this.def.impact.id, end, this.def.impact.height);
        // Live puts a player's impact in slot 2, so two in one tick do not overwrite each other.
        if (this.def.impact.slot != null && target.performGraphicInSlot) {
          target.performGraphicInSlot(this.def.impact.slot, graphic);
        } else {
          target.performGraphic(graphic);
        }
      }
      // Capture: the javelin's hit and the shaman's water impact are heard as the projectile lands.
      const run = npc.__colosseumRun;
      if (run && this.def.sounds) {
        Shared.later(npc, ticksFor(end), () => {
          if (run.stage !== "wave") return;
          for (const sound of this.def.sounds) {
            if (sound.area) Shared.areaSound(run.player, Shared.SOUND[sound.id], tileOf(target), { radius: sound.area });
            else Shared.sound(run.player, Shared.SOUND[sound.id]);
          }
        });
      }
    }

    hits(npc, target) {
      return Array.from({ length: this.def.hits ?? 1 }, () => {
        const hit = new PendingHit(npc, target, this, this.hitDelay);
        CombatFactory.applyStyleDamage(hit, maxHit(npc, this.def.max));
        return hit;
      });
    }
  }

  /** Every fifth attack is the javelin thrown into the air at the player's tile. */
  class JavelinMethod extends EnemyMethod {
    constructor() {
      super("javelin");
      this.artillery = false;
    }

    start(npc, target) {
      // Per NPC, not per method: the provider can hand the same instance more than one colossus.
      npc.__colosseumAttacks = (npc.__colosseumAttacks ?? 0) + 1;
      this.artillery = npc.__colosseumAttacks % JAVELIN.artilleryEvery === 0;
      if (!this.artillery) {
        super.start(npc, target);
        return;
      }
      const run = npc.__colosseumRun;
      if (!run) return;
      npc.performAnimation(new Animation(JAVELIN.anim));
      npc.performGraphic(gfx(JAVELIN.fireGfx, JAVELIN.fireGfxDelay, 0));
      // Capture (every live artillery: 114 of 114 across five recordings, 96 of them with the player
      // on the move): the tile is the player's at the END of the tick after the cast - what the NPC
      // sees as the second tick begins - while the shadow and the falling javelin are only drawn
      // on the third. The cast tick's tile matches 103 of 114, the end of cast+2's 104 and cast+3's 66.
      // The colossus dying does not stop it: a javelin already in the air still lands. The wave
      // ending does.
      const landing = () => target.getLocation().clone();
      let at = landing();
      Shared.later(run, JAVELIN.aimTicks, () => {
        if (!run || run.stage !== "wave") return;
        at = landing();
      });
      Shared.later(run, JAVELIN.landTicks, () => {
        if (!run || run.stage !== "wave") return;
        target.getPacketSender?.()?.sendGraphic(gfx(JAVELIN.shadowGfx, JAVELIN.impactGfxDelay, 0), at);
        target.getPacketSender?.()?.sendGraphic(gfx(JAVELIN.landingGfx, JAVELIN.impactGfxDelay, 0), at);
      });
      // Capture: the falling javelin's whoosh (8356) is sent three ticks in, heard during the fall.
      Shared.later(run, JAVELIN.whooshTicks, () => {
        if (!run || run.stage !== "wave") return;
        Shared.sound(run.player, Shared.SOUND.JAVELIN_ARTILLERY_WHOOSH, { delay: JAVELIN.whooshDelay });
      });
      Shared.later(run, JAVELIN.impactTicks, () => {
        if (!run || run.stage !== "wave") return;
        const landsOnPlayer = target.getLocation().equals(at);
        // Capture: the impact is the blast graphic and the floor sound (8352, range 15) on the tile,
        // whether it catches the player or not, and the damage lands on the same tick.
        target.getPacketSender?.()?.sendGraphic(gfx(JAVELIN.blastGfx, 0, 0), at);
        Shared.areaSound(run.player, Shared.SOUND.JAVELIN_HIT_FLOOR,
          { x: at.getX(), y: at.getY(), z: at.getZ?.() ?? 0 }, { radius: 15 });
        Hazards.javelinLanded(run, { x: at.getX(), y: at.getY() });
        if (!landsOnPlayer) return;
        run.hurt(Math.floor(Math.random() * (maxHit(npc, JAVELIN.max) + 1)));
      });
    }

    hits(npc, target) {
      return this.artillery ? [] : super.hits(npc, target);
    }
  }

  /**
   * The Manticore's attacks go through the engine's own combat cycle, as any NPC's: each tick the
   * NPC is processed, after its step and before any player moves, the engine checks the standard
   * combat line (CombatRange.canReach) and the attack delay, then asks canAttack and calls start.
   * An attack is either the first "spot" (no orbs yet: the charge follows four ticks later) or a
   * volley; the attack speed of 10 is the volley cycle. See manticoreSpot and manticoreVolley.
   */
  class ManticoreMethod extends CombatMethod {
    constructor() {
      super();
      this.stance = CombatType.MAGIC;
      this.silent = false;
    }

    type() {
      return this.stance;
    }

    attackSpeed() {
      return ENEMY.manticore.speed;
    }

    attackDistance() {
      return ENEMY.manticore.range;
    }

    /**
     * Asked by the engine once the line is open and the attack delay is up. The spot needs nothing
     * more; a volley needs its charge (the orbs) and the pair's five-tick phase. A refusal keeps the
     * target and leaves the delay alone, so the engine asks again next tick.
     */
    canAttack(npc) {
      const state = npc.__manticore;
      const run = npc.__colosseumRun;
      if (!state || !run || run.stage !== "wave") return false;
      if (!state.seen) return true;
      if (!state.awaiting || run.waveTicks < state.chargedAt + MANTICORE.launchAfter) return false;
      return manticorePhaseClear(run, npc);
    }

    start(npc) {
      const run = npc.__colosseumRun;
      // Capture (R1 t718 spot, t728 volley): the throw sound 8382 comes with the first orb only;
      // the spot is silent. The engine plays the NPC's attack sound after start unless told not to.
      this.silent = !npc.__manticore.seen;
      if (this.silent) manticoreSpot(run, npc);
      else manticoreVolley(run, npc);
    }

    playsOwnAttackSound() {
      return this.silent;
    }

    /** One orb leaves: the slot clears, and the style's projectile flies with its hit. */
    throwOrb(npc, target, style, index) {
      if (!npc.isRegistered()) return;
      npc.performGraphicInSlot?.(index + 1, null);
      npc.__manticore.thrown = index + 1;
      if (npc.getHitpoints() <= 0 || target.getHitpoints() <= 0) return;
      if (index === 0) npc.performAnimation(new Animation(MANTICORE.throwAnim));
      const orb = MANTICORE.orbs[style];
      const height = MANTICORE.orbHeights[index];
      this.stance = CombatType[style];
      // Mantimayhem: two of each orb, each rolled on its own.
      const count = tierOf(npc, "mantimayhem") >= 1 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        // Capture: each orb is a single projectile (start 0, ending 30 cycles in, the first from
        // progress 50); the Mantimayhem twin starts five cycles in (live-recorded under tier III).
        const shot = Projectile.createProjectile(npc, target, orb.projectile, i === 0 ? 0 : MANTICORE.orbSecondStart,
          MANTICORE.orbTravel, height / 4, MANTICORE.orbEndHeight / 4);
        shot.withAngle?.(MANTICORE.orbAngle);
        shot.withProgress?.(index === 0 && i === 0 ? 50 : 0);
        shot.sendProjectile();
        const hit = new PendingHit(npc, target, this, ticksFor(MANTICORE.orbTravel));
        CombatFactory.applyStyleDamage(hit, maxHit(npc, orb.max));
        CombatFactory.addPendingHit(hit);
      }
      target.performGraphic(gfx(orb.impact, MANTICORE.orbTravel, 100));
      // Mantimayhem II: an UNPROTECTED HIT envenoms (Wiki: "unprotected attacks to inflict venom",
      // "upon an unprotected hit"), so the prayer is read as the orb lands - the tick its damage
      // resolves - not as it is thrown (the flick that blocks the hit's damage blocks the venom
      // too).
      if (tierOf(npc, "mantimayhem") >= 2) {
        const { PrayerHandler } = Shared.core();
        const run = npc.__colosseumRun;
        Shared.later(npc, ticksFor(MANTICORE.orbTravel), () => {
          if (npc.getHitpoints() <= 0 || !target.isRegistered?.() || !target.isPlayer?.()) return;
          if (!PrayerHandler.isActivated(target, PrayerHandler[PROTECTION[style]])) {
            Effects.envenom(run, target);
          }
        });
      }
    }

    hits() {
      return [];
    }
  }

  /** A swing that comes while still moving waits for the member's OWN next swing, not the tick
   *  the skip is noticed: the phase a skip costs a full cycle (live's archer: 1105, 1111, 1117,
   *  1129), and measuring it from the current tick would lock the three onto one cadence as they
   *  run in together (mage and berserker would swing together every six ticks). */
  class WarbandMethod extends EnemyMethod {
    canAttack(npc) {
      if (!npc.getMovementQueue?.()?.didMoveThisCycle?.()) return true;
      const now = cycle();
      const due = npc.__colosseumSwingDue ?? now;
      const next = due + this.def.speed;
      npc.__colosseumSwingDue = next;
      npc.getCombat().setAttackDelay(Math.max(1, next - now));
      return false;
    }
  }

  const forKind = (kind) => {
    if (kind === "javelin") return JavelinMethod;
    if (kind === "manticore") return ManticoreMethod;
    const base = TRIO_KINDS.has(kind) ? WarbandMethod : EnemyMethod;
    return class extends base { constructor() { super(kind); } };
  };
  classes = { EnemyMethod, WarbandMethod, JavelinMethod, ManticoreMethod, forKind };
  return classes;
}

/** Every enemy waits 3 ticks after appearing; the trio then swing a tick apart, and run. */
function onSpawn(npc) {
  const kind = kindOf(npc.getId());
  if (kind === "manticore") {
    // Capture (R1, R2, R3 - all 17 charged Manticores): a Manticore walks to the player
    // only until it can see them. Its steps are taken with line of sight lost or the player
    // beyond its range of 15 - 167 steps without sight against 30 with it, most of those in the
    // two ticks after the spawn - and it stops on the tick sight returns: R1 w4 stopped three
    // tiles out, w8 fifteen tiles out, and every "adjacent" stop was a player standing beside the
    // tile where sight came back (1819,3112 against 1818,3112, ten times). Walking on to
    // melee range, with sight held, is not live's. The engine's ordinary rule - walk until in
    // range with sight, stop, follow again if sight is lost - is the live one, before and after
    // the first volley: live's charged Manticores do move when the player kites (see
    // manticoreVolley; R6 t1607 walks twelve tiles after its first throw). Two manticores
    // charge together; only their first volleys are staggered, when both are ready on one tick.
    // Its first attack (the spot, see manticoreSpot) waits the same 3 ticks as every enemy's.
    npc.__manticore = { seen: false, awaiting: false, chargedAt: -1, volleyAt: -1, lastVolleyAt: -1, thrown: 0, order: manticoreOrder(npc) };
    npc.getCombat().setAttackDelay(SPAWN_ATTACK_DELAY);
    return;
  }
  const stagger = SPAWN_ATTACK_DELAY + (TRIO_STAGGER[kind] ?? 0);
  npc.getCombat().setAttackDelay(stagger);
  npc.__colosseumSwingDue = cycle() + stagger;
  // Routefinders (Combat.SMART_PATHING_FLAG): the warband trio (Wiki, Fremennik warband berserker:
  // "able to use routefinding, and as such will move around pillars to reach players"; the trio's
  // own tendWarband walk takes precedence in the arena) and the Red Flag minotaur (Wiki, Minotaur
  // (Fortis Colosseum): "minotaurs will gain the ability to routefind", "impossible to safespot";
  // the plain minotaur does not).
  if (TRIO_KINDS.has(kind) || npc.getId() === Waves.ids().minotaurRouting) {
    npc.setFlag?.("combat:smart-pathing");
  }
  // Wiki (Strategies, Red Flag): "other NPCs, such as the reinforcement serpent shamans in waves
  // 10 and 11, will also be able to move into the minotaur's occupied tiles" - the routefinding
  // minotaur neither blocks others nor is blocked by them. Without it the pursuit stalls behind a
  // colossus's footprint: the route is recomputed every tick into tiles the queue refuses to step
  // on, and the minotaur stands frozen at the gate.
  //
  // Both halves are recorded. Not blocked: capture 1150's wave-10 minotaur walked a
  // straight line up x=1834 at a tile a tick and spent twelve ticks (14375-14386) with its corner
  // inside a Javelin Colossus's footprint as the colossus walked beside it - two 3x3s overlapping,
  // the only cross-3x3 overlap in that capture's 63,000 steps. Not blocking: the same run's
  // reinforcement serpent shaman stepped into the footprint the minotaur had just raised (t14360,
  // the minotaur moving to (1824,3092) first by index order). What a chase cannot show is the
  // player's tile: an NPC stops beside its target whether or not it could step on it (osrs-docs,
  // "none of them steps onto its own target"), so 0 steps onto the player over both minotaur kinds
  // measures nothing.
  if (npc.getId() === Waves.ids().minotaurRouting) {
    npc.setFlag?.(Shared.core().NPC.WALK_THROUGH_ENTITIES_FLAG);
  }
  if (!TRIO_KINDS.has(kind)) return;
  npc.setMovementSteps?.(RUN_STEPS);
  npc.setFlag?.(Shared.core().NPC.WALK_THROUGH_ENTITIES_FLAG);
}

// ---------------------------------------------------------------- the Manticore's own cycle

/**
 * The orb order is rolled once per wave and shared by every Manticore in it (capture: R1 w9's two
 * both throw [magic, melee, ranged], w11's both [ranged, magic, melee]; w10's pair shares only its
 * first orb - noted as the one exception).
 */
function manticoreOrder(npc) {
  const run = npc.__colosseumRun;
  if (!run) return ORB_ORDERS.usual[0];
  const orders = tierOf(npc, "mantimayhem") >= 3 ? ORB_ORDERS.any : ORB_ORDERS.usual;
  run.__manticoreOrders ??= {};
  if (!run.__manticoreOrders[run.wave]) {
    run.__manticoreOrders[run.wave] = orders[Math.floor(run.random() * orders.length)];
  }
  return run.__manticoreOrders[run.wave];
}

/** Graphic's constructor reads a height of 0-2 as a priority, so set the fields directly. */
function gfx(id, delay = 0, height = 0) {
  return Object.assign(new (Shared.core().Graphic)(id), { delay, height });
}

/**
 * The Manticore's sight is the engine's ordinary combat reach check, the same one every other NPC
 * attack goes through (CombatRange.canReach: in range over the footprints, not standing on the
 * player, and a projectile line from the player's tile to the NPC's footprint bounds), and it is
 * the engine that makes it: in its post-movement combat step, so with the Manticore's tile AFTER
 * this tick's step and the player's tile BEFORE theirs (NPCs are processed before players). The
 * Manticore has no sight rule of its own, and the plugin makes no line check.
 *
 * Capture (eight live recordings, 35 Manticores, 252 volleys): with those two tiles, every volley
 * leaves on a tick the line is open, and a held volley leaves on the first tick it opens again -
 * including the 14 that leave on a tick the Manticore steps, which a check before movement fired a
 * tick late. The pillar trap is this line: with the Manticore at (1819,3113) and the player at
 * (1818,3112), the line to the footprint's nearest tile runs through the SW pillar's corner tile
 * (1818,3113) and is blocked; stepping to (1819,3112) opens it (wave 4 held 82 ticks, wave 7 271).
 * The earlier hand-rolled rays (any of the 3x3 tiles, the centre tile) were fitting artefacts: do
 * not reintroduce them.
 */

/**
 * The spot: the Manticore's first attack, which throws nothing. The charge follows four ticks
 * later, whatever the line does meanwhile, and the engine's attack delay brings the first volley
 * at the spot +10, the charge +6 - the same cycle as every reload (volley, charge at +4, volley at
 * +10), the spot standing in for a volley with no orbs.
 *
 * Capture (all 33 first charges of the eight live recordings): the
 * charge is exactly four ticks after the first tick, from the spawn +3 on, that the standard line
 * is open - 33 of 33. The spawn +3 is the attack delay every enemy waits on spawn
 * (SPAWN_ATTACK_DELAY): in 20 of them the line is open on the spawn tick and the two after it, and
 * none charges from those; in all 33 it is shut on the spawn +3 itself. The four ticks are committed: R6's t2312 charge
 * follows a line open only on t2308 (and lost by the next tick), sol w7's t2231 a line open only
 * on its moving t2227, R2's t692 a line that shut for a tick at t689. That replaces the old
 * "walked in and stopped" gate and its five-tick walking memory, both fitted to the same samples.
 */
function manticoreSpot(run, npc) {
  npc.__manticore.seen = true;
  npc.__manticore.spottedAt = run.waveTicks;
  Shared.later(npc, MANTICORE.chargeAfterSpot, () => {
    if (!npc.isRegistered() || npc.getHitpoints() <= 0 || run.stage !== "wave") return;
    manticoreCharge(run, npc);
  });
}

/**
 * Capture (R1 w9): the launching is phased, not the charging - the second Manticore's volleys sit
 * exactly five behind the first's, for as long as both live (2370/2380/... vs 2375/2385/...). Both
 * cycles are ten ticks, so five is the phase: a volley waits for the first tick it keeps five clear
 * of every other's last volley (a pair left to itself drifts onto adjacent ticks and stays there).
 * Read on every tick the engine asks, so a held volley that regains sight still lands on it.
 */
function manticorePhaseClear(run, npc) {
  let phase = 0;
  for (const other of run.npcs) {
    const otherState = other.__manticore;
    if (other === npc || !otherState || otherState.lastVolleyAt < 0 || other.getHitpoints() <= 0) continue;
    const anchor = otherState.lastVolleyAt;
    phase += ((anchor + MANTICORE.volleyPhase - run.waveTicks - phase) % ENEMY.manticore.speed
      + ENEMY.manticore.speed) % ENEMY.manticore.speed;
  }
  return phase === 0;
}

/** The charge: the animation now, and the three orbs surface a tick apart over the next ticks. */
function manticoreCharge(run, npc) {
  const { Animation } = Shared.core();
  npc.__manticore.chargedAt = run.waveTicks;
  // Every volley waits for sight, the reloads too (capture, R5 w5: the volley due at 1441 came at
  // 1464, the tick the player walked back into view, with the reload charge played at 1435 as ever;
  // R2 w5: due 1132, thrown 1136 the same way). The cadence itself is automatic: the charge
  // comes at the volley +4 and the volley at the charge +6 (R1 w4: +722, throws +728/738/748),
  // sight or none.
  npc.__manticore.awaiting = true;
  // The reload charge's orbs must be drawn again: the redraw block only guards the throwing
  // window, and it keys on the volley it saw last, so after the first volley no orb
  // would ever be redrawn.
  npc.__manticore.volleyAt = -1;
  npc.__manticore.thrown = 0;
  npc.performAnimation(new Animation(MANTICORE.chargeAnim));
}

/**
 * A volley, from the engine's attack (ManticoreMethod.start): the three orbs leave a tick apart,
 * then the reload charge at +4; the next volley is the engine's attack delay of 10 later (capture
 * R1 w4: charge +722, throws +728/738/748), once the line is open and the phase allows.
 */
function manticoreVolley(run, npc) {
  const method = Shared.core().CombatFactory.getMethod(npc);
  /**
   * Capture (R2, R3, R6): a charged Manticore keeps pathing. When the player breaks line
   * of sight or range it walks again - R6's t1607 one takes twelve steps after its first throw
   * (t1848-1857, t1863-1864, the player running to (1834,3098)), another paces at t1436 and t1476
   * (moving on a throw tick), R2's spawn-854 one steps 8 ticks after its first throw, and
   * R3's t2274-2275 step-aside is the smallest case. The R1 capture's Manticores never move
   * after their first volley, but the player stands still within sight there, which is what the
   * ordinary chase rule gives anyway. No movement lock: the engine's "walk until in range with
   * sight, stop, follow again if sight is lost" is the live rule (same as the pre-charge phase).
   */
  npc.__manticore.volleyAt = run.waveTicks;
  npc.__manticore.lastVolleyAt = run.waveTicks;
  npc.__manticore.awaiting = false;
  const throwOne = (index) => method?.throwOrb(npc, run.player, npc.__manticore.order[index], index);
  throwOne(0);
  for (let index = 1; index < 3; index++) {
    Shared.later(npc, index, () => {
      if (npc.isRegistered() && npc.getHitpoints() > 0) throwOne(index);
    });
  }
  Shared.later(npc, MANTICORE.reloadAfter, () => {
    if (!npc.isRegistered() || npc.getHitpoints() <= 0 || run.stage !== "wave") return;
    manticoreCharge(run, npc);
  });
}

/**
 * The held orbs spin in place, redrawn every tick until each one's turn to leave (capture: a spin
 * lasts 60 client cycles, so every second tick would leave a gap where it flashed off). The spot
 * and the volleys themselves are the engine's attacks (ManticoreMethod.canAttack/start).
 */
function tendManticores(run) {
  for (const npc of run.npcs) {
    const state = npc.__manticore;
    if (!state || state.chargedAt < 0 || npc.getHitpoints() <= 0) continue;
    state.order.forEach((style, index) => {
      const since = run.waveTicks - state.chargedAt - MANTICORE.orbAppearsAfter - index;
      if (since < 0 || index < state.thrown) return;
      // A redraw after the orb's own throw tick would put a thrown orb back.
      if (state.volleyAt >= 0 && run.waveTicks - state.volleyAt >= index) return;
      const orb = MANTICORE.orbs[style];
      npc.performGraphicInSlot?.(index + 1, gfx(orb.projectile, 0, MANTICORE.orbHeights[index]));
    });
  }
}

const CARDINALS = [[0, 1], [1, 0], [0, -1], [-1, 0]];

function offsetOf(npc) {
  return npc.__colosseumOffset ?? Waves.TRIO_OFFSETS[kindOf(npc.getId())];
}

function open(run, x, y) {
  const { RegionManager } = Shared.core();
  return (RegionManager.getClipping(x, y, 0, run.area) & RegionManager.BLOCKED_MASK) === 0;
}

/**
 * Where one of the trio heads: its own tile beside the player, or, when a pillar takes that
 * tile, the nearest open side tile no other warbander claims; null to hold still. Routing to
 * a blocked tile would fall back to the nearest reachable one - possibly the player's own,
 * where it can't attack (Offline_Scape found the same).
 */
function warbandTile(run, npc, trio) {
  const at = run.player.getLocation();
  const [dx, dy] = offsetOf(npc);
  if (open(run, at.getX() + dx, at.getY() + dy)) return { x: at.getX() + dx, y: at.getY() + dy };
  const claimed = new Set(trio.filter((other) => other !== npc).map((other) => offsetOf(other).join()));
  const here = npc.getLocation();
  const options = CARDINALS
    .filter((offset) => !claimed.has(offset.join()))
    .map(([ox, oy]) => ({ x: at.getX() + ox, y: at.getY() + oy }))
    .filter(({ x, y }) => open(run, x, y))
    .sort((a, b) => Math.max(Math.abs(a.x - here.getX()), Math.abs(a.y - here.getY()))
      - Math.max(Math.abs(b.x - here.getX()), Math.abs(b.y - here.getY())));
  return options[0] ?? null;
}

/** Each of the trio routes to its own tile beside the player instead of the usual chase. */
function tendWarband(run) {
  const { PathFinder } = Shared.core();
  const trio = [...run.npcs].filter((npc) => TRIO_KINDS.has(kindOf(npc.getId())) && npc.getHitpoints() > 0);
  for (const npc of trio) {
    const tile = warbandTile(run, npc, trio);
    const here = npc.getLocation();
    npc.getCombat().preserveMovementForTicks(1);
    if (!tile || (here.getX() === tile.x && here.getY() === tile.y)) continue;
    PathFinder.calculateWalkRoute(npc, tile.x, tile.y);
  }
}

/** The style each of the trio is weak to always hits, for the attacker's maximum. */
function weakness(event) {
  const { attacker, target, combatType } = event;
  if (!attacker?.isPlayer?.() || !target?.__colosseumRun) return;
  const weakTo = WEAKNESS[kindOf(target.getId())];
  if (!weakTo || combatType !== Shared.core().CombatType[weakTo]) return;
  event.forceAccurate = true;
  event.forceMaxHit = true;
}

/** Mod Arcane: a Minotaur heals eligible enemies below 75%, using centre-to-centre sight. Returns how many. */
function tendMinotaurs(run, ticks) {
  let heals = 0;
  if (ticks % MINOTAUR_HEAL.every !== 0) return heals;
  const { Animation, CombatRange, Graphic, Projectile, RegionManager } = Shared.core();
  for (const minotaur of run.npcs) {
    if (kindOf(minotaur.getId()) !== "minotaur" || minotaur.getHitpoints() <= 0) continue;
    if (CombatRange.footprintDistance(minotaur.getLocation(), minotaur.getSize(), run.player.getLocation()) <= 1) continue;
    const centre = Projectile.centreOf(minotaur);
    for (const other of run.npcs) {
      if (kindOf(other.getId()) === "minotaur" || other.getHitpoints() <= 0) continue;
      const max = other.getMaxHitpoints?.() ?? other.getHitpoints();
      if (other.getHitpoints() * 4 >= max * 3) continue;
      const targetCentre = Projectile.centreOf(other);
      if (centre.getDistance(targetCentre) > MINOTAUR_HEAL.range) continue;
      if (!RegionManager.canProjectileAttackReturn(centre, targetCentre, 1, minotaur.getPrivateArea())) continue;
      // Capture: he heals with the "magic attack" animation (10844) and the healed enemy gets a heal
      // splat (type 6) and the tzhaar heal graphic, not a projectile.
      minotaur.performAnimation(new Animation(MINOTAUR_HEAL.anim));
      const healed = max - other.getHitpoints();
      other.setHitpoints(max);
      heals++;
      other.showHitsplat?.(healed, { mine: Shared.HEAL_SPLAT, others: Shared.HEAL_SPLAT });
      // Capture: the heal graphic floats at 128 on a size-3 colossus and at 64 on a size-1 enemy
      // (R1: the javelin colossus's 128, the standard mager's 64).
      other.performGraphic(Object.assign(new Graphic(MINOTAUR_HEAL.gfx), {
        delay: 0,
        height: (other.getSize?.() ?? 1) >= 3 ? 128 : 64,
      }));
    }
  }
  return heals;
}

/** Gives the NPCs with these ids the combat method of one enemy kind. */
function provide(api, kind, ...ids) {
  api.registerNpcCombatMethodProvider(ids, build().forKind(kind), { singleton: false });
}

module.exports = function registerColosseumEnemies(api) {
  Shared.bind(api);
  const ids = Waves.ids();
  provide(api, "berserker", ids.berserker);
  provide(api, "seer", ids.seer);
  provide(api, "archer", ids.archer);
  provide(api, "shaman", ids.shaman);
  provide(api, "jaguar", ids.jaguar);
  provide(api, "javelin", ids.javelin);
  provide(api, "manticore", ids.manticore);
  provide(api, "shockwave", ids.shockwave);
  provide(api, "minotaur", ids.minotaur, ids.minotaurRouting);
  api.onCombatHitRoll(weakness);
  api.onCustomEvent("combat:damage-applied", manticoreHurt);
};

/**
 * Capture (R1 112 of 112 hits that dealt damage, R3 39 of 39, R7 18 of 18,
 * R9 51 of 51): a hit on the Manticore plays `magmaquiris_hit` (600) as an **area**
 * sound of range 10 at its own tile, and a hit that deals nothing plays none (34 zero splats, no
 * sound); the heal splat plays none either. The shared `npc-combat-sounds.json` cannot carry it:
 * its entries go out as private synths, and live sends this one positioned.
 */
function manticoreHurt(event) {
  const npc = event?.target;
  const run = npc?.__colosseumRun;
  if (!run || run.stage !== "wave" || npc.getId?.() !== Waves.ids().manticore) return;
  if ((event.hit?.getHealthLost?.() ?? 0) <= 0) return;
  const at = npc.getLocation();
  Shared.areaSound(run.player, Shared.SOUND.MANTICORE_HIT, { x: at.getX(), y: at.getY(), z: 0 }, { radius: 10 });
}

module.exports.ENEMY = ENEMY;
module.exports.kindOf = kindOf;
module.exports.onSpawn = onSpawn;
module.exports.tendManticores = tendManticores;
module.exports.tendMinotaurs = tendMinotaurs;
module.exports.tendWarband = tendWarband;
module.exports.warbandTile = warbandTile;
module.exports.weakness = weakness;
module.exports.build = build;
module.exports.SPAWN_ATTACK_DELAY = SPAWN_ATTACK_DELAY;
module.exports.TRIO_STAGGER = TRIO_STAGGER;
module.exports.JAVELIN = JAVELIN;
module.exports.MANTICORE = MANTICORE;
module.exports.RUN_STEPS = RUN_STEPS;
module.exports.MINOTAUR_HEAL = MINOTAUR_HEAL;
