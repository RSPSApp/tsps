/**
 * The Final Dawn: Augur Metzli's fight in the crypt under the Ruins of Mokhaiotl
 * (https://oldschool.runescape.wiki/w/Metzli,_Teokan_of_Ranul, https://oldschool.runescape.wiki/w/The_Final_Dawn,
 * https://oldschool.runescape.wiki/w/The_Final_Dawn/Quick_guide). The ids, tiles and timings come from two rsprox
 * recordings of the live fight: 3128 (ticks 3876-3891, an attempt left by teleport, and 4083-4306, a kill) and 1162
 * (ticks 10396-10446). Ticks below count from the action they belong to.
 *
 * - "Metzli has 600 hitpoints, and Prince Itzla will assist you in the fight." She stands on her tile (1311,9497) in a
 *   15x15 room and attacks every three ticks, at the player and at Itzla both, starting in her ranged (sun) form:
 *   seq 12226 + spotanim 3318, projectile 3303; in her magic (moon) form seq 12231 + spotanim 3312, projectile 3313
 *   and impact spotanim 3299. Itzla always takes 0 from them (3128).
 * - "Every three attacks, Metzli will perform a special attack based on her current active style". Her own versions
 *   of Ennius's and Lucius's specials live here; the Ennius and Lucius fights have theirs, and the three could share
 *   one implementation later.
 *   - Sunfire / Moonfire Waves: lines of wave NPCs (14350/14351 fire, 14352/14353 moon) cross the room from one edge,
 *     a tile a tick, leaving a gap. "simply stand on the row/column that doesn't have sunfire on it". Two at once
 *     come from opposite sides three ticks apart. Fire burns ("You have been set alight!"); moon turns prayers off.
 *   - Sunfire / Moonfire Sweeper: two full lines close in on the middle, and "two white portals to her sides"
 *     (locs 56672 / 56671) teleport whoever steps on one behind its line. After it, "Metzli will change combat
 *     styles" (spotanim 3328 to moon, 3327 back to sun).
 *   - Sunfire Blast (Ennius's, "used twice in a row"): every tile explodes (map_anim 3310) but one ring round her
 *     (3311); off the ring "moderate damage and inflict a weak burn".
 *   - Triple Projectile (Lucius's, moon form): a 2x2 safespot NPC (14349) appears; "Failing to be in this zone before
 *     the projectile hits will deal heavy damage and disable protection prayers."
 * - At 10% she enrages: "Enough! This ends now!", "a wall of fire in all cardinal directions" (loc 56599) and "She will
 *   not use any auto-attacks. Instead, she will target the quadrant that the player and Itzla are on. A white portal
 *   will additionally spawn to move to the next quadrant". "Itzla will react to the mechanic but will be unable to
 *   attack her." She kneels (14314, seq 12251) when she dies.
 *
 * Everything marked "estimate" is not pinned by the recordings, the Wiki or the two videos cited at QUADRANT_DAMAGE.
 * The fight is started with the custom event "final-dawn:metzli-fight" { player, boss, ally } and reports its end
 * with "final-dawn:metzli-defeated" { player, npc }; it knows nothing of quest stages.
 */

const BOSS = 14313; // vmq4_metzli_boss
const BOSS_DONE = 14314; // vmq4_metzli_boss_done
const FIRE_WAVE = 14350; // vmq4_metzli_fire_wave
const FIRE_WAVE_SOUND = 14351; // vmq4_metzli_fire_wave_withsound
const MOON_WAVE = 14352; // vmq4_metzli_moon_wave
const MOON_WAVE_SOUND = 14353; // vmq4_metzli_moon_wave_withsound
const MOON_SAFESPOT = 14349; // vmq4_metzli_moon_safespot
const FLAME_WALL = 56599; // Fire
const SUN_TELEPORT = 56671; // vmq4_metzli_sun_teleport
const MOON_TELEPORT = 56672; // vmq4_metzli_moon_teleport

const SEQ = Object.freeze({
  rangedAttack: 12226, // vmq4_cultist_ranged_fire_launch_01
  magicAttack: 12231, // vmq4_metzli_magic_water_cast01
  waves: 8973, // human_spellcast_resurrect
  cast: 12233, // vmq4_metzli_cast (Sunfire Blast, the enrage)
  triple: 12265, // vmq4_cultist_magic_water_cast02
  quadrant: 12228, // vmq4_metzli_ranged_fire_launch_enraged_01
  kneel: 12251, // vmq4_metzli_kneel_down_highpriority
  fireWaveGone: 12238, // vfx_vmq4_metzli_fire_wall_despawn
  fireWaveSoundGone: 12239,
  moonWaveGone: 12243, // vfx_vmq4_metzli_water_wall_despawn
  moonWaveSoundGone: 12244,
  safespotUp: 12271, // vmq4_protection_cultist_magic_air_spawn_01
  safespotGone: 12273, // vmq4_protection_cultist_magic_air_despawn_01
  block: 424, // human_unarmedblock
  itzlaSlash: 390, // human_sword_slash
  itzlaFlyback: 12213,
  staffReady: 813, // human_staffready
  halberdWalk: 1205, // human_halberdwalk_f
});

const SPOT = Object.freeze({
  rangedLaunch: 3318,
  magicLaunch: 3312,
  magicImpact: 3299, // vmq4_impact_cultist_magic_water_01
  fireWavesCast: 3323, // vfx_vmq4_metzli_fire_wall_cast
  moonWavesCast: 3324, // vfx_vmq4_metzli_water_wall_cast
  cast: 3322, // vfx_vmq4_metzli_cast
  blast: 3310, // vfx_vmq4_ennius_fire_explosion
  blastSafe: 3311,
  tripleCast: 3315,
  absorb: 3305, // vmq4_protection_cultist_magic_absorb
  toSun: 3327, // vmq4_transform_metzli_sun
  toMoon: 3328, // vmq4_transform_metzli_moon
  portalMark: 3325, // vmq4_teleport_metzli_reappear_idle_01
  portalGone: 3326, // vmq4_teleport_metzli_disappear_despawn_01
  moonTeleport: 3344,
  sunTeleport: 3342, // vmq4_sun_teleport_spotanim
  wallRise: 3308,
  quadrantCast: 3320,
  quadrantShadow: 2380, // gargboss_debris_shadow_90_small
});

const PROJECTILE = Object.freeze({
  ranged: 3303,
  magic: 3313, // vmq4_projectile_metzli_magic_water_01
  triple: 3316, // vmq4_projectile_cultist_magic_water_04
  quadrant: 3321, // vfx_vmq4_metzli_ranged_fire_projectile_enraged_01
});

const SOUND = Object.freeze({
  magicImpact: 10589,
  blast: 10580,
  triple: 4030,
  portalUp: 10585,
  portalGone: 10573,
  teleport: 4425,
  enrage: 10590,
  walls: 10579,
  quadrant: 10584,
  kneel: 512,
});

/** Body models (OSRS body customisation) of her two forms. */
const FORM = Object.freeze({
  sun: { models: [57200], spot: SPOT.toSun, baseAnimations: null },
  moon: { models: [57199], spot: SPOT.toMoon, baseAnimations: { idle: SEQ.staffReady, walk: SEQ.halberdWalk } },
});

const ARENA = Object.freeze({ minX: 1304, maxX: 1318, minY: 9490, maxY: 9504, z: 1 });
const CENTRE = Object.freeze([1311, 9497]);

const HITPOINTS = 600;
/** Wiki: "Upon reaching 10% of her health, Metzli will enter an enrage phase". */
const ENRAGE_HITPOINTS = 60;
/** 1162 tick 10439: a hit took her to 0 before her enrage and she stood back up at 48. */
const ENRAGE_FLOOR = 48;

const FIRST_ATTACK_TICKS = 4; // 3128: added 4083, first attack 4087
const ATTACK_TICKS = 3; // the definition's speed; 3128 autos 3 apart
const SPECIAL_GAP = 4; // 3128: each special 4 ticks after the auto before it
const AFTER_WAVES = 7; // from the last line cast: 4094 -> 4101, 4155 -> 4162
const AFTER_BLAST = 5; // 4122 -> 4127; repeats 5 apart (4216, 4221)
const BLAST_REPEAT = 5;
const AFTER_TRIPLE = 8; // 4172 -> 4180; repeats 3 apart (4169, 4172)
const TRIPLE_REPEAT = 3;
const AFTER_SWEEPER = 11; // 4134 -> transform 4143 -> attack 4145
const SWITCH_AFTER_SWEEPER = 9;
const SECOND_LINE = 3; // 4202 / 4205, 4152 / 4155

const WAVE_MOVES = 14; // edge to edge
const SWEEP_MOVES = 7; // edge to the middle
const SINGLE_GAP = 3; // 4094 x1310-1312, 4108 y9494-9496, 3887 x1306-1308
const DOUBLE_GAP = 2; // 4202/4205 and the others (once 1)
/** Captured wave hits 21 and 27 (fire), 25 and 17 (moon). Estimate: anything between. */
const WAVE_DAMAGE = [17, 27];
const BURN_DAMAGE = 10; // varbit player_own_burn_damage_total: 10 on each burn (3128 4103, 4221)
const BLAST_RINGS = [2, 3, 4]; // 4122 r4; 4216 r4, 4221 r3; 4274 r2, 4279 r3, 4284 r4; 1162 10438 r2
const BLAST_LANDS = 4; // 4216 -> 4220
/** Captured: 18 on the player, 18 and 17 on Itzla. Estimate: 16-20 round that. */
const BLAST_DAMAGE = [16, 20];
const TRIPLE_LANDS = 6; // projectile end 180 cycles
/** Estimate: Lucius's "heavy damage"; no recording has a miss. */
const TRIPLE_DAMAGE = [25, 40];
const PORTAL_TICKS = 6; // 4134 up, 4140 gone
const SWEEP_PORTAL_OFFSET = 2; // 4134: (1309,9497) and (1313,9497)
const SWEEP_DESTINATION_OFFSET = 5; // 4139: (1309,9497) -> (1306,9497)

const ENRAGE_LINE = "Enough! This ends now!";
const QUADRANT_TICKS = 5; // 4294, 4299
const QUADRANT_FIRST = 5; // 4289 enrage -> 4294 first strike
const QUADRANT_LANDS = 4; // projectile end 120 cycles
/**
 * Quadrant strikes. Not in either recording (the player got out of each). Two videos show hits of 18
 * (https://www.youtube.com/watch?v=4CESusjXzGE at 44:26) and 24 (https://www.youtube.com/watch?v=7pg1gGb3z7A at 2:46).
 * Estimate: 18-24.
 */
const QUADRANT_DAMAGE = [18, 24];

/** Itzla's slash: every 4 ticks (definition; 3128 4088, 4092), landing a tick later. Captured 0-8; estimate max 8. */
const ITZLA_ATTACK_TICKS = 4;
const ITZLA_MAX_HIT = 8;

const BURN_MESSAGE = "<col=ff8e32>You have been set alight!";
const PRAYERS_MESSAGE = "<col=a53fff>Your prayers have been disabled!";

let api = null;
let core = null;
let NO_SWING = null;
let STYLE = null;
let ArenaArea = null;
const fights = new Map();

// ---------------------------------------------------------------- small helpers

function rand([min, max]) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function tile(x, y) {
  return new core.Location(x, y, ARENA.z);
}

function inArena(location) {
  return location.getZ() === ARENA.z && location.getX() >= ARENA.minX && location.getX() <= ARENA.maxX
    && location.getY() >= ARENA.minY && location.getY() <= ARENA.maxY;
}

function distance(a, b) {
  return Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
}

function sameTile(a, b) {
  return a.getX() === b.getX() && a.getY() === b.getY() && a.getZ() === b.getZ();
}

function animate(mobile, id) {
  mobile.performAnimation(new core.Animation(id));
}

function spot(mobile, id, delay = 0) {
  mobile.performGraphic(core.Graphic.delayed(id, delay));
}

function mapSpot(fight, id, x, y, delay = 0) {
  fight.player.getPacketSender().sendGraphic(core.Graphic.delayed(id, delay), tile(x, y));
}

function synth(fight, id, delay = 0) {
  fight.player.getPacketSender().sendSound(id, 1, delay);
}

function areaSound(fight, id, x, y, delay = 0, radius = 9) {
  fight.player.getPacketSender().sendAreaSound(id, x, y, ARENA.z, 1, delay, radius, 0);
}

function later(fight, ticks, run) {
  fight.events.push({ at: fight.tick + ticks, run });
}

/** Typeless scripted damage: no roll, no prayer. */
function hurt(fight, target, damage, delay = 0) {
  if (!target?.isRegistered?.() || target.getHitpoints() <= 0) return;
  core.CombatFactory.addPendingHit(new core.PendingHit(fight.boss, target, STYLE.typeless, {
    damage, delay, rollAccuracy: false, handleAfterHitEffects: false, bypassProtectionPrayer: true, experience: false,
  }));
}

function disablePrayers(player) {
  const active = player.getPrayerActive?.();
  const praying = Array.isArray(active) ? active.some(Boolean) : true;
  core.PrayerHandler.deactivatePrayers(player);
  if (praying) player.sendMessage(PRAYERS_MESSAGE);
}

/** The burn, with its message only when none is burning already (3128 4141: none for a second stack). */
function burn(fight) {
  const { player, boss } = fight;
  const query = { target: player, stacks: 0 };
  api.emitCustomEvent("combat:burn-remaining", query);
  api.emitCustomEvent("combat:burn", { attacker: boss, target: player, damage: BURN_DAMAGE });
  if (!query.stacks) player.sendMessage(BURN_MESSAGE);
}

/** Which quarter of the room a tile is in: [east?, north?]. Estimate: the wall lines count with the south/west side. */
function quadrantOf(location) {
  return [location.getX() > CENTRE[0], location.getY() > CENTRE[1]];
}

// ---------------------------------------------------------------- the fight's area

function defineArena() {
  const { PrivateArea, Boundary } = core;
  return class MetzliArena extends PrivateArea {
    constructor(fight) {
      super([new Boundary(ARENA.minX, ARENA.maxX, ARENA.minY, ARENA.maxY, ARENA.z)]);
      this.fight = fight;
    }
    getName() { return "Augur Metzli's chamber"; }
    isMulti() { return true; }
    /** 3128 3888: a teleport out of the fight is allowed (it ends it). */
    canTeleport() { return null; }
    postLeave(mobile, logout) {
      if (mobile === this.fight.player) end(this.fight, { leaving: true });
      super.postLeave(mobile, logout);
    }
  };
}

// ---------------------------------------------------------------- start and end

/** "final-dawn:metzli-fight" { player, boss, ally }: the fight starts, her first attack four ticks on. */
function begin(event) {
  const { player, boss, ally } = event ?? {};
  // A real NPC only: the quest's stub-world tests hand it stand-ins.
  if (!(boss instanceof core.Mobile) || !player?.isRegistered?.() || !boss.isRegistered() || boss.getId() !== BOSS) return;
  const running = fights.get(player);
  if (running && !running.over) return;
  const fight = {
    player, boss, ally: ally?.isRegistered?.() ? ally : null, tick: 0, events: [], over: false,
    form: "sun", phase: 0, plan: [], autosLeft: 0, nextAction: FIRST_ATTACK_TICKS,
    lines: [], portals: [], safespots: [], walls: [], enraged: false, enragePending: false,
    allyNextAttack: FIRST_ATTACK_TICKS, allyGoal: null, teleports: [], lastAt: new Map(), task: null,
  };
  fights.set(player, fight);
  boss.__metzliFight = fight;
  if (fight.ally) fight.ally.__metzliFight = fight;

  fight.area = new ArenaArea(fight);
  fight.area.enter(player);
  fight.area.add(boss);
  if (fight.ally) fight.area.add(fight.ally);

  boss.setHitpoints(HITPOINTS);
  boss.setUntargetable(false);
  boss.getCombat().reset();
  boss.getMovementQueue().reset().setBlockMovement(true);
  boss.setMobileInteraction(player);
  setForm(fight, "sun", false);
  if (fight.ally) {
    fight.ally.getMovementQueue().setBlockMovement(false);
    fight.ally.setMovementSteps(2); // 3128: Itzla runs (4120, 4124, 4128)
    fight.ally.setMobileInteraction(boss);
  }
  startPhase(fight);

  const task = new (class extends core.Task {
    constructor() { super(1, fight, false); }
    execute() { if (!process(fight)) this.stop(); }
  })();
  fight.task = task;
  core.TaskManager.submit(task);
}

function end(fight, { keepBoss = false, leaving = false } = {}) {
  if (fight.over) return;
  fight.over = true;
  fights.delete(fight.player);
  clearHazards(fight);
  const { boss, ally, area } = fight;
  for (const npc of [boss, ally]) {
    if (!npc) continue;
    npc.__metzliFight = null;
    // Out of the area first: it goes with the fight, the quest's NPCs do not.
    if (area && npc.getArea?.() === area) area.remove(npc);
    npc.getCombat().reset();
    npc.setMobileInteraction(null);
  }
  if (!keepBoss && boss?.isRegistered?.()) {
    // 3128 4083: back in the room, she starts again at full health.
    boss.setHitpoints(HITPOINTS);
    setForm(fight, "sun", false);
    boss.setTypeCustomisation(null);
  }
  fight.task?.stop();
  // Ended in the room (her death): the player is back on the shared map, where the quest's NPCs are.
  if (!leaving && area && fight.player.getArea?.() === area) area.leave(fight.player, false);
}

function clearHazards(fight) {
  for (const line of fight.lines.splice(0)) for (const npc of line.npcs) removeNpc(npc);
  for (const safe of fight.safespots.splice(0)) removeNpc(safe.npc);
  for (const portal of fight.portals.splice(0)) removeLoc(portal.loc);
  for (const wall of fight.walls.splice(0)) removeLoc(wall);
  fight.teleports.length = 0;
}

/** Each tick: what is due, the waves, the portals, Itzla, then her next action. */
function process(fight) {
  if (fight.over) return false;
  const { player, boss } = fight;
  if (!player.isRegistered() || !boss.isRegistered() || !inArena(player.getLocation()) || player.getHitpoints() <= 0) {
    end(fight);
    return false;
  }
  fight.tick++;
  runTeleports(fight);
  const due = fight.events.filter((event) => event.at <= fight.tick);
  fight.events = fight.events.filter((event) => event.at > fight.tick);
  for (const event of due) {
    if (fight.over) return false;
    event.run();
  }
  if (fight.over) return false;
  moveLines(fight);
  watchPortals(fight);
  if (fight.ally?.isRegistered?.()) allyTick(fight);
  if (!fight.enraged && fight.tick >= fight.nextAction) act(fight);
  for (const mobile of [player, fight.ally]) if (mobile) fight.lastAt.set(mobile, mobile.getLocation().clone());
  return !fight.over;
}

// ---------------------------------------------------------------- the rotation

/**
 * What each phase (sun, moon, sun, ... switched by every sweeper) does between its autos. 3128's: sun [W1 W1 B1 S],
 * moon [W2 T2 S], sun [W2 B2 S], moon [W2 S], sun [B3] and the enrage; 1162's first: [W1 W2 B1]. Estimate: the first
 * phase as captured (its second waves single or double), every later sun phase [W2 B S] and every moon phase [W2 T S].
 */
function startPhase(fight) {
  const sun = fight.form === "sun";
  if (fight.phase === 0) {
    fight.plan = ["waves1", Math.random() < 0.5 ? "waves1" : "waves2", "blast", "sweeper"];
  } else {
    fight.plan = ["waves2", sun ? "blast" : "triple", "sweeper"];
  }
  fight.autosLeft = autosPerSpecial(fight);
}

/** 3128: two autos between specials in the first two phases, one after (estimate beyond the fifth). */
function autosPerSpecial(fight) {
  return fight.phase < 2 ? 2 : 1;
}

/** Blast / triple projectile casts in a row: 1, 2, 2, ..., 3 (3128 phases 0, 1, 2 and 4). Estimate between. */
function repeats(fight) {
  if (fight.phase === 0) return 1;
  return fight.phase < 4 ? 2 : 3;
}

function act(fight) {
  if (fight.enragePending || fight.boss.getHitpoints() <= ENRAGE_HITPOINTS) {
    enrage(fight);
    return;
  }
  if (fight.autosLeft > 0) {
    fight.autosLeft--;
    autoAttack(fight);
    fight.nextAction = fight.tick + (fight.autosLeft > 0 ? ATTACK_TICKS : SPECIAL_GAP);
    return;
  }
  const special = fight.plan.shift();
  if (!special) {
    startPhase(fight);
    act(fight);
    return;
  }
  fight.autosLeft = autosPerSpecial(fight);
  if (special === "waves1" || special === "waves2") {
    const lines = special === "waves1" ? 1 : 2;
    castWaves(fight, lines);
    fight.nextAction = fight.tick + (lines - 1) * SECOND_LINE + AFTER_WAVES;
  } else if (special === "blast") {
    const count = repeats(fight);
    castBlasts(fight, count);
    fight.nextAction = fight.tick + (count - 1) * BLAST_REPEAT + AFTER_BLAST;
  } else if (special === "triple") {
    const count = repeats(fight);
    castTriple(fight);
    for (let i = 1; i < count; i++) later(fight, i * TRIPLE_REPEAT, () => castTriple(fight));
    fight.nextAction = fight.tick + (count - 1) * TRIPLE_REPEAT + AFTER_TRIPLE;
  } else {
    castSweeper(fight);
    fight.nextAction = fight.tick + AFTER_SWEEPER;
  }
}

// ---------------------------------------------------------------- autos

/** One auto at the player and Itzla: 3128 4087 (ranged), 4145 (magic). Itzla's is always a 0. */
function autoAttack(fight) {
  const { boss, player, ally } = fight;
  const sun = fight.form === "sun";
  animate(boss, sun ? SEQ.rangedAttack : SEQ.magicAttack);
  spot(boss, sun ? SPOT.rangedLaunch : SPOT.magicLaunch);
  boss.setMobileInteraction(player);
  for (const target of [player, ally]) {
    if (!target?.isRegistered?.() || !inArena(target.getLocation())) continue;
    const d = distance(boss.getLocation(), target.getLocation());
    // Captured flight times: ranged 41 + max(19, 8d) cycles, magic 60 + max(30, 12d).
    const start = sun ? 41 : 60;
    const endCycle = sun ? start + Math.max(19, 8 * d) : start + Math.max(30, 12 * d);
    core.Projectile.createProjectile(boss, target, sun ? PROJECTILE.ranged : PROJECTILE.magic, start, endCycle,
      sun ? 163 : 320, sun ? 146 : 124).withAngle(sun ? 15 : 16).withProgress(sun ? 11 : 12).sendProjectile();
    const delay = core.Projectile.ticksToLand(endCycle);
    if (!sun) {
      spot(target, SPOT.magicImpact, endCycle);
      if (target === player) areaSound(fight, SOUND.magicImpact, target.getLocation().getX(), target.getLocation().getY(), endCycle, 5);
    }
    if (target === player) {
      core.CombatFactory.addPendingHit(new core.PendingHit(boss, player, sun ? STYLE.ranged : STYLE.magic, delay));
    } else {
      core.CombatFactory.addPendingHit(new core.PendingHit(boss, target, sun ? STYLE.ranged : STYLE.magic, {
        damage: 0, delay, rollAccuracy: false, handleAfterHitEffects: false, experience: false,
      }));
    }
  }
}

// ---------------------------------------------------------------- waves and sweepers

const SIDES = Object.freeze({
  south: { axis: "y", from: ARENA.minY, dir: 1 },
  north: { axis: "y", from: ARENA.maxY, dir: -1 },
  west: { axis: "x", from: ARENA.minX, dir: 1 },
  east: { axis: "x", from: ARENA.maxX, dir: -1 },
});
const OPPOSITE = Object.freeze({ south: "north", north: "south", west: "east", east: "west" });

function crossRange(axis) {
  return axis === "y" ? [ARENA.minX, ARENA.maxX] : [ARENA.minY, ARENA.maxY];
}

/** A gap of `width` tiles somewhere along the line (estimate: anywhere). */
function randomGap(axis, width) {
  const [min, max] = crossRange(axis);
  const first = min + Math.floor(Math.random() * (max - min - width + 2));
  return new Set(Array.from({ length: width }, (_, i) => first + i));
}

function castWaves(fight, count) {
  const side = pick(Object.keys(SIDES));
  const width = count === 1 ? SINGLE_GAP : DOUBLE_GAP;
  castLine(fight, side, randomGap(SIDES[side].axis, width), WAVE_MOVES);
  if (count > 1) {
    later(fight, SECOND_LINE, () => castLine(fight, OPPOSITE[side], randomGap(SIDES[side].axis, width), WAVE_MOVES));
  }
}

/** Her cast and a line on `side`'s edge, the tiles in `gap` left open. 3128 4094: all on the cast's tick. */
function castLine(fight, side, gap, moves) {
  const { boss } = fight;
  const sun = fight.form === "sun";
  animate(boss, SEQ.waves);
  spot(boss, sun ? SPOT.fireWavesCast : SPOT.moonWavesCast);
  const { axis, from, dir } = SIDES[side];
  const [min, max] = crossRange(axis);
  const line = { side, axis, dir, pos: from, prev: from, moved: 0, moves, gap, npcs: [], hit: new Set(), born: fight.tick, sun };
  let first = true;
  for (let c = min; c <= max; c++) {
    if (gap.has(c)) continue;
    const id = sun ? (first ? FIRE_WAVE_SOUND : FIRE_WAVE) : (first ? MOON_WAVE_SOUND : MOON_WAVE);
    first = false;
    const [x, y] = axis === "y" ? [c, from] : [from, c];
    const npc = spawnHazard(fight, id, x, y);
    if (!npc) continue;
    line.npcs.push(npc);
  }
  fight.lines.push(line);
  touchLine(fight, line);
  return line;
}

function spawnHazard(fight, id, x, y) {
  const npc = api.spawnNpc({ id, x, y, z: ARENA.z, wanderRadius: 0, owner: fight.player, ownerOnly: true });
  if (!npc) return null;
  npc.__skipDefaultRespawn = true;
  npc.setUntargetable(true);
  npc.setFlag("movement:ignore-clipping", true);
  npc.setFlag("movement:walk-through-entities", true);
  fight.area.add(npc);
  return npc;
}

function removeNpc(npc) {
  if (npc?.isRegistered?.()) api.removeNpc(npc);
}

/** A tile a tick; at the end its despawn animation, then gone (3128 4094: moves to 4108, anim 4109, gone 4110). */
function moveLines(fight) {
  for (const line of [...fight.lines]) {
    const age = fight.tick - line.born;
    if (line.moved < line.moves && age > 0) {
      // Walked from the tick after the cast, a tile a tick, ignoring clipping and whoever stands there.
      if (line.moved === 0) for (const npc of line.npcs) npc.getMovementQueue().addCheckpoint(lineEnd(line, npc));
      line.prev = line.pos;
      line.pos += line.dir;
      line.moved++;
      touchLine(fight, line);
    } else if (age === line.moves + 1) {
      line.npcs.forEach((npc, i) => animate(npc, line.sun
        ? (i === 0 ? SEQ.fireWaveSoundGone : SEQ.fireWaveGone)
        : (i === 0 ? SEQ.moonWaveSoundGone : SEQ.moonWaveGone)));
    } else if (age >= line.moves + 2) {
      for (const npc of line.npcs) removeNpc(npc);
      fight.lines.splice(fight.lines.indexOf(line), 1);
    }
  }
}

function lineEnd(line, npc) {
  const at = npc.getLocation();
  const to = line.pos + line.dir * line.moves;
  return line.axis === "y" ? tile(at.getX(), to) : tile(to, at.getY());
}

/**
 * The line burns the player where it stands or where it passed them going the other way, once per line
 * (3128 4102 / 4140 fire, 4155 / 4250 moon). A teleport through a portal is not a crossing.
 */
function touchLine(fight, line) {
  const { player } = fight;
  if (line.hit.has(player)) return;
  const at = player.getLocation();
  const along = line.axis === "y" ? at.getY() : at.getX();
  const cross = line.axis === "y" ? at.getX() : at.getY();
  if (line.gap.has(cross)) return;
  const was = fight.lastAt.get(player);
  const wasAlong = was ? (line.axis === "y" ? was.getY() : was.getX()) : along;
  const teleported = fight.teleportedTick === fight.tick;
  const crossed = !teleported && line.moved > 0 && (wasAlong - line.prev) * (along - line.pos) < 0;
  if (along !== line.pos && !crossed) return;
  line.hit.add(player);
  waveHit(fight, line.sun);
}

function waveHit(fight, sun) {
  const { player } = fight;
  hurt(fight, player, rand(WAVE_DAMAGE), 1);
  if (sun) later(fight, 2, () => burn(fight)); // 3128: hit 4102, "set alight" 4103
  else later(fight, 1, () => disablePrayers(player));
}

/**
 * Sunfire / Moonfire Sweeper: two full lines from opposite edges close on her line in seven moves, and two portals two
 * tiles to her sides send whoever stands on one five tiles out, behind its line. 3128 4134 (fire, west/east), 4187
 * (moon), 4230 (fire, north/south).
 */
function castSweeper(fight) {
  const sun = fight.form === "sun";
  const side = pick(Object.keys(SIDES));
  const { axis } = SIDES[side];
  castLine(fight, side, new Set(), SWEEP_MOVES);
  castLine(fight, OPPOSITE[side], new Set(), SWEEP_MOVES);
  const loc = sun ? MOON_TELEPORT : SUN_TELEPORT;
  const graphic = sun ? SPOT.moonTeleport : SPOT.sunTeleport;
  // Captured rotations: west 0 / east 2 (4134), north 1 / south 0 (4230).
  const ends = axis === "x"
    ? [[-1, 0], [1, 2]]
    : [[1, 1], [-1, 0]];
  for (const [sign, rotation] of ends) {
    const [px, py] = axis === "x" ? [CENTRE[0] + sign * SWEEP_PORTAL_OFFSET, CENTRE[1]] : [CENTRE[0], CENTRE[1] + sign * SWEEP_PORTAL_OFFSET];
    const [dx, dy] = axis === "x" ? [CENTRE[0] + sign * SWEEP_DESTINATION_OFFSET, CENTRE[1]] : [CENTRE[0], CENTRE[1] + sign * SWEEP_DESTINATION_OFFSET];
    openPortal(fight, loc, graphic, [px, py], rotation, [dx, dy]);
  }
  later(fight, SWITCH_AFTER_SWEEPER, () => {
    if (fight.enraged) return;
    // "After every sweeper attack, Metzli will change combat styles"
    setForm(fight, sun ? "moon" : "sun", true);
    fight.phase++;
    startPhase(fight);
  });
}

// ---------------------------------------------------------------- portals

function addLoc(fight, id, [x, y], rotation = 0) {
  const object = new core.GameObject(id, tile(x, y), 10, rotation, fight.area);
  fight.area.add(object);
  core.ObjectManager.register(object, true);
  return object;
}

function removeLoc(object) {
  if (object) core.ObjectManager.deregister(object, true);
}

/** A portal for PORTAL_TICKS, its destination marked every tick (3325), gone with 3326 (3128 4134-4140). */
function openPortal(fight, id, graphic, [x, y], rotation, destination) {
  const portal = { loc: addLoc(fight, id, [x, y], rotation), at: [x, y], destination, graphic, opened: fight.tick };
  fight.portals.push(portal);
  areaSound(fight, SOUND.portalUp, x, y);
  for (let t = 1; t <= PORTAL_TICKS; t++) later(fight, t, () => {
    if (!fight.portals.includes(portal)) return;
    mapSpot(fight, SPOT.portalMark, destination[0], destination[1]);
    if (t === PORTAL_TICKS) closePortal(fight, portal);
  });
  return portal;
}

function closePortal(fight, portal) {
  const index = fight.portals.indexOf(portal);
  if (index < 0) return;
  fight.portals.splice(index, 1);
  removeLoc(portal.loc);
  mapSpot(fight, SPOT.portalGone, portal.at[0], portal.at[1]);
  areaSound(fight, SOUND.portalGone, portal.at[0], portal.at[1]);
}

/** Standing on a portal at the end of a tick: there the next (3128 4138 on, 4139 at (1306,9497)). */
function watchPortals(fight) {
  for (const portal of fight.portals) {
    if (portal.opened === fight.tick) continue;
    for (const mobile of [fight.player, fight.ally]) {
      if (!mobile?.isRegistered?.()) continue;
      const at = mobile.getLocation();
      if (at.getX() !== portal.at[0] || at.getY() !== portal.at[1]) continue;
      if (fight.teleports.some((pending) => pending.mobile === mobile)) continue;
      fight.teleports.push({ mobile, portal, at: fight.tick + 1 });
    }
  }
}

function runTeleports(fight) {
  const due = fight.teleports.filter((pending) => pending.at <= fight.tick);
  fight.teleports = fight.teleports.filter((pending) => pending.at > fight.tick);
  for (const { mobile, portal } of due) {
    const destination = tile(...portal.destination);
    if (mobile === fight.player) {
      mobile.getMovementQueue().reset();
      mobile.moveTo(destination);
      fight.teleportedTick = fight.tick;
      // 3128 4300: Itzla goes with the player.
      if (fight.enraged && fight.ally?.isRegistered?.()) allyJump(fight, destination, portal.graphic);
    } else {
      allyJump(fight, destination, portal.graphic);
      continue;
    }
    spot(mobile, portal.graphic);
    areaSound(fight, SOUND.teleport, destination.getX(), destination.getY(), 0, 6);
  }
}

function allyJump(fight, destination, graphic) {
  const { ally } = fight;
  ally.getMovementQueue().reset();
  ally.telejump(destination);
  spot(ally, graphic);
  fight.allyGoal = null;
}

// ---------------------------------------------------------------- Sunfire Blast

/** "Same as the one used by Ennius, except used twice in a row": 3128 4216 / 4221 (r4, r3), 4274-4284 (r2, r3, r4). */
function castBlasts(fight, count) {
  let ring = pick(BLAST_RINGS);
  // Estimate: from the outer or inner ring it steps across; from the middle one, either way.
  const step = ring === 4 ? -1 : ring === 2 ? 1 : pick([-1, 1]);
  for (let i = 0; i < count; i++) {
    const r = ring;
    if (i === 0) castBlast(fight, r);
    else later(fight, i * BLAST_REPEAT, () => castBlast(fight, r));
    ring = Math.min(4, Math.max(2, ring + step));
  }
}

/** Every tile but hers explodes (3310, 120 + 2d cycles late) save the ring of radius `ring` (3311); damage four ticks on. */
function castBlast(fight, ring) {
  const { boss } = fight;
  animate(boss, SEQ.cast);
  spot(boss, SPOT.cast);
  synth(fight, SOUND.blast);
  const at = boss.getLocation();
  for (let x = ARENA.minX; x <= ARENA.maxX; x++) {
    for (let y = ARENA.minY; y <= ARENA.maxY; y++) {
      const d = Math.max(Math.abs(x - at.getX()), Math.abs(y - at.getY()));
      if (d === 0) continue;
      if (d === ring) mapSpot(fight, SPOT.blastSafe, x, y);
      else mapSpot(fight, SPOT.blast, x, y, 120 + 2 * d);
    }
  }
  later(fight, BLAST_LANDS, () => {
    for (const mobile of [fight.player, fight.ally]) {
      if (!mobile?.isRegistered?.() || distance(mobile.getLocation(), boss.getLocation()) === ring) continue;
      hurt(fight, mobile, rand(BLAST_DAMAGE));
      if (mobile === fight.player) later(fight, 1, () => burn(fight)); // 3128: hit 4220, "set alight" 4221
    }
  });
}

// ---------------------------------------------------------------- Triple Projectile

/**
 * "Same as the one used by Lucius, except used twice in a row": a projectile at the player's tile, a 2x2 safespot near
 * them (3128 4169: four tiles east; 4172: a tile west of the target). Inside when it lands: absorbed (3305, block).
 * Prayers went off when it landed though the player stood inside (3128 4175), so they go off either way.
 */
function castTriple(fight) {
  const { boss, player } = fight;
  animate(boss, SEQ.triple);
  spot(boss, SPOT.tripleCast);
  synth(fight, SOUND.triple);
  const target = player.getLocation().clone();
  new core.Projectile(core.Projectile.centreOf(boss), target, null, PROJECTILE.triple, 30, 180, 168, 138, fight.area)
    .withSource(boss).withAngle(16).withProgress(64).sendProjectile();
  const [sx, sy] = safespotTile(fight, target);
  const npc = spawnHazard(fight, MOON_SAFESPOT, sx, sy);
  if (npc) animate(npc, SEQ.safespotUp);
  const safe = { npc, x: sx, y: sy };
  fight.safespots.push(safe);
  later(fight, TRIPLE_LANDS, () => {
    const at = player.getLocation();
    const inside = at.getX() >= sx && at.getX() <= sx + 1 && at.getY() >= sy && at.getY() <= sy + 1;
    if (inside) {
      animate(player, SEQ.block);
      spot(player, SPOT.absorb);
    } else {
      hurt(fight, player, rand(TRIPLE_DAMAGE));
    }
    disablePrayers(player);
    if (npc) animate(npc, SEQ.safespotGone);
  });
  later(fight, TRIPLE_LANDS + 1, () => {
    removeNpc(npc);
    const index = fight.safespots.indexOf(safe);
    if (index >= 0) fight.safespots.splice(index, 1);
  });
}

/** Estimate: a 2x2 in the room, clear of her tile, whose nearest tile is one to four tiles from the target. */
function safespotTile(fight, target) {
  const boss = fight.boss.getLocation();
  const options = [];
  for (let x = ARENA.minX; x < ARENA.maxX; x++) {
    for (let y = ARENA.minY; y < ARENA.maxY; y++) {
      if (boss.getX() >= x && boss.getX() <= x + 1 && boss.getY() >= y && boss.getY() <= y + 1) continue;
      const dx = target.getX() < x ? x - target.getX() : target.getX() > x + 1 ? target.getX() - x - 1 : 0;
      const dy = target.getY() < y ? y - target.getY() : target.getY() > y + 1 ? target.getY() - y - 1 : 0;
      const d = Math.max(dx, dy);
      if (d >= 1 && d <= 4) options.push([x, y]);
    }
  }
  return options.length ? pick(options) : [target.getX(), target.getY()];
}

// ---------------------------------------------------------------- forms

function setForm(fight, form, announce) {
  const { boss } = fight;
  fight.form = form;
  const look = FORM[form];
  boss.setTypeCustomisation({ models: look.models });
  boss.setBaseAnimations(look.baseAnimations);
  if (announce) boss.performGraphicInSlot(2, core.Graphic.delayed(look.spot, 0));
}

// ---------------------------------------------------------------- the enrage

/**
 * 3128 4289-4303: back to sun form, the shout and cast the tick after, the walls the tick after that, Itzla thrown into
 * the player's quarter, then a strike at the player's quarter every five ticks with a portal out of it.
 */
function enrage(fight) {
  const { boss, player } = fight;
  fight.enraged = true;
  fight.enragePending = false;
  setForm(fight, "sun", true);
  later(fight, 1, () => {
    boss.forceChat(ENRAGE_LINE);
    player.getPacketSender().sendTypedMessage(core.ChatType.NPC_SAY, `Augur Metzli|${ENRAGE_LINE}`);
    animate(boss, SEQ.cast);
    spot(boss, SPOT.cast);
    synth(fight, SOUND.enrage);
    for (const axis of [0, 1, 2]) player.getPacketSender().sendCameraShake(axis, 5, 0, 0);
  });
  later(fight, 2, () => raiseWalls(fight));
  later(fight, 3, () => throwAlly(fight));
  later(fight, QUADRANT_FIRST, () => strikeQuadrant(fight));
}

/** 28 fires on her row and column, rising outward (3308, 3 * (d - 2) cycles late). */
function raiseWalls(fight) {
  synth(fight, SOUND.walls);
  const [cx, cy] = CENTRE;
  const tiles = [];
  for (let y = ARENA.minY; y <= ARENA.maxY; y++) if (y !== cy) tiles.push([cx, y]);
  for (let x = ARENA.minX; x <= ARENA.maxX; x++) if (x !== cx) tiles.push([x, cy]);
  // Estimate (no recording has anyone on her row or column then): whoever stands there is put a step into the
  // quarter they count as in, off the fire.
  for (const mobile of [fight.player, fight.ally]) {
    if (!mobile?.isRegistered?.()) continue;
    const at = mobile.getLocation();
    if (at.getX() !== cx && at.getY() !== cy) continue;
    mobile.getMovementQueue().reset();
    const to = tile(at.getX() === cx ? cx - 1 : at.getX(), at.getY() === cy ? cy - 1 : at.getY());
    if (mobile === fight.player) mobile.moveTo(to);
    else mobile.telejump(to);
  }
  for (const [x, y] of tiles) {
    fight.walls.push(addLoc(fight, FLAME_WALL, [x, y]));
    const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
    mapSpot(fight, SPOT.wallRise, x, y, Math.max(0, 3 * (d - 2)));
  }
}

/** 3128 4292: Itzla flies back (12213) into the player's quarter. Estimate: beside the player. */
function throwAlly(fight) {
  const { ally, player } = fight;
  if (!ally?.isRegistered?.()) return;
  ally.getMovementQueue().reset();
  const [east, north] = quadrantOf(player.getLocation());
  const at = player.getLocation();
  const candidates = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1], [0, 0]]
    .map(([dx, dy]) => [at.getX() + dx, at.getY() + dy])
    .filter(([x, y]) => x !== CENTRE[0] && y !== CENTRE[1] && inArena(tile(x, y))
      && (x > CENTRE[0]) === east && (y > CENTRE[1]) === north);
  const [x, y] = candidates[0] ?? [at.getX(), at.getY()];
  animate(ally, SEQ.itzlaFlyback);
  ally.exactMove(tile(x, y), { startCycles: 0, endCycles: 30 });
  fight.allyGoal = null;
}

/** The quarter's middle and how its portal leads clockwise (SW -> NW -> NE -> SE). */
const QUADRANTS = Object.freeze([
  // [east, north], middle, portal, rotation, destination, face angle. SW and NW captured (3128 4294, 4299).
  { key: [false, false], middle: [1307, 9493], portal: [1307, 9496], rotation: 0, destination: [1307, 9498], angle: 256 },
  { key: [false, true], middle: [1307, 9501], portal: [1310, 9501], rotation: 2, destination: [1312, 9501], angle: 768 },
  // Estimates: NE and SE mirror them.
  { key: [true, true], middle: [1315, 9501], portal: [1315, 9498], rotation: 2, destination: [1315, 9496], angle: 1280 },
  { key: [true, false], middle: [1315, 9493], portal: [1312, 9493], rotation: 0, destination: [1310, 9493], angle: 1792 },
]);

function quadrantFor(location) {
  const [east, north] = quadrantOf(location);
  return QUADRANTS.find(({ key }) => key[0] === east && key[1] === north);
}

/** One strike at the player's quarter (3128 4294): turn, cast, a shell into its middle, a portal out. */
function strikeQuadrant(fight) {
  const { boss, player } = fight;
  if (fight.over) return;
  const quadrant = quadrantFor(player.getLocation());
  boss.setMobileInteraction(null);
  boss.setFaceAngle(quadrant.angle);
  animate(boss, SEQ.quadrant);
  spot(boss, SPOT.quadrantCast);
  const [mx, my] = quadrant.middle;
  new core.Projectile(core.Projectile.centreOf(boss), tile(mx, my), null, PROJECTILE.quadrant, 30, 120, 124, 10, fight.area)
    .withSource(boss).withAngle(25).withProgress(40).sendProjectile();
  mapSpot(fight, SPOT.quadrantShadow, mx, my, 51);
  for (let x = mx - 3; x <= mx + 3; x++) {
    for (let y = my - 3; y <= my + 3; y++) mapSpot(fight, SPOT.blast, x, y, 114 + 3 * (Math.abs(x - mx) + Math.abs(y - my)));
  }
  synth(fight, SOUND.quadrant, 115);
  openPortal(fight, MOON_TELEPORT, SPOT.moonTeleport, quadrant.portal, quadrant.rotation, quadrant.destination);
  later(fight, QUADRANT_LANDS, () => {
    for (const mobile of [fight.player, fight.ally]) {
      if (!mobile?.isRegistered?.() || quadrantFor(mobile.getLocation()) !== quadrant) continue;
      hurt(fight, mobile, rand(QUADRANT_DAMAGE));
    }
  });
  later(fight, QUADRANT_TICKS, () => strikeQuadrant(fight));
}

// ---------------------------------------------------------------- Itzla

/**
 * Prince Itzla fights beside the player: a slash every four ticks from beside her (0-8), out of the waves' way through
 * their gap, through a sweeper's portal, and with the player in the enrage, where he does not attack.
 * His movement is an estimate built on what 3128 shows him doing.
 */
function allyTick(fight) {
  const { ally, boss, player } = fight;
  const at = ally.getLocation();
  if (fight.enraged) {
    if (distance(at, player.getLocation()) > 1 && quadrantFor(at) === quadrantFor(player.getLocation())) {
      goTo(fight, player.getLocation());
    }
    return;
  }
  const goal = allyGoal(fight);
  if (goal) {
    if (!sameTile(at, goal)) goTo(fight, goal);
    return;
  }
  const beside = besideBoss(fight);
  if (!beside.some((t) => sameTile(t, at))) {
    goTo(fight, nearest(beside, at));
    return;
  }
  fight.allyGoal = null;
  ally.setMobileInteraction(boss);
  if (fight.tick < fight.allyNextAttack) return;
  fight.allyNextAttack = fight.tick + ITZLA_ATTACK_TICKS;
  animate(ally, SEQ.itzlaSlash);
  core.CombatFactory.addPendingHit(new core.PendingHit(ally, boss, STYLE.melee, {
    damage: Math.floor(Math.random() * (ITZLA_MAX_HIT + 1)), delay: 1, rollAccuracy: false,
    handleAfterHitEffects: false, experience: false,
  }));
}

/** Where Itzla is going to be safe: a gap in a moving line, or a sweeper's portal. */
function allyGoal(fight) {
  const at = fight.ally.getLocation();
  const sweep = fight.portals.length > 0 && fight.lines.some((line) => line.moves === SWEEP_MOVES);
  if (sweep) {
    const portal = fight.portals
      .map((p) => tile(...p.at))
      .sort((a, b) => distance(a, at) - distance(b, at))[0];
    return portal;
  }
  const line = fight.lines.find((l) => l.moved < l.moves && l.gap.size > 0);
  if (!line) return null;
  const cross = line.axis === "y" ? at.getX() : at.getY();
  if (line.gap.has(cross)) return at;
  const gaps = [...line.gap].sort((a, b) => Math.abs(a - cross) - Math.abs(b - cross));
  return line.axis === "y" ? tile(gaps[0], at.getY()) : tile(at.getX(), gaps[0]);
}

function besideBoss(fight) {
  const b = fight.boss.getLocation();
  const p = fight.player.getLocation();
  return [[0, -1], [-1, 0], [1, 0], [0, 1]]
    .map(([dx, dy]) => tile(b.getX() + dx, b.getY() + dy))
    .filter((t) => !sameTile(t, p));
}

function nearest(tiles, at) {
  return [...tiles].sort((a, b) => distance(a, at) - distance(b, at))[0];
}

function goTo(fight, target) {
  const queue = fight.ally.getMovementQueue();
  if (fight.allyGoal && sameTile(fight.allyGoal, target) && queue.size() > 0) return;
  fight.allyGoal = target.clone();
  queue.reset();
  queue.addCheckpoint(target.clone());
}

// ---------------------------------------------------------------- death

/**
 * Before her enrage she cannot die: a killing blow leaves her at 48 (1162 10439) and the enrage follows. In it, she
 * kneels (3128 4302 hit, 4303 14314 + 12251) and the quest hears of it a tick later. Itzla cannot die (estimate).
 */
function beforeDeath(event) {
  const npc = event.npc;
  const fight = npc?.__metzliFight;
  if (!fight || fight.over) return;
  if (npc === fight.ally) {
    event.preventDeath = true;
    npc.setHitpoints(1);
    return;
  }
  if (npc !== fight.boss) return;
  event.preventDeath = true;
  if (!fight.enraged) {
    npc.setHitpoints(ENRAGE_FLOOR);
    fight.enragePending = true;
    return;
  }
  npc.setHitpoints(1);
  defeated(fight);
}

function defeated(fight) {
  const { boss, player } = fight;
  boss.setUntargetable(true);
  player.getCombat().reset();
  end(fight, { keepBoss: true });
  const kneel = new (class extends core.Task {
    constructor() { super(1, boss, false); this.ticks = 0; }
    execute() {
      this.ticks++;
      if (this.ticks === 1) {
        boss.setTypeCustomisation(null);
        boss.setBaseAnimations(null);
        boss.setNpcTransformationId(BOSS_DONE);
        animate(boss, SEQ.kneel);
        if (player.isRegistered()) player.getPacketSender().sendSound(SOUND.kneel, 1, 0);
        return;
      }
      this.stop();
      api.emitCustomEvent("final-dawn:metzli-defeated", { player, npc: boss });
    }
  })();
  core.TaskManager.submit(kneel);
}

// ---------------------------------------------------------------- attach

function defineStyles() {
  const { CombatMethod, CombatType } = core;
  class Style extends CombatMethod {
    constructor(type) { super(); this.kind = type; }
    type() { return this.kind; }
    hits() { return []; }
    canAttack() { return false; }
  }
  return {
    ranged: new Style(CombatType.RANGED),
    magic: new Style(CombatType.MAGIC),
    melee: new Style(CombatType.MELEE),
    typeless: new Style(CombatType.MAGIC),
  };
}

/** Her own swings come from the fight; the engine's combat never swings for her (her definition is aggressive). */
function defineNoSwing() {
  const { CombatMethod, CombatType } = core;
  return class MetzliHolds extends CombatMethod {
    type() { return CombatType.RANGED; }
    hits() { return []; }
    canAttack() { return false; }
    attackDistance() { return 15; }
  };
}

module.exports = function attachMetzliFight(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  STYLE = defineStyles();
  NO_SWING = defineNoSwing();
  ArenaArea = defineArena();
  api.registerNpcCombatMethodProvider(BOSS, NO_SWING);
  api.onCustomEvent("final-dawn:metzli-fight", begin);
  api.onNpcBeforeDeath(beforeDeath);
};

module.exports._test = {
  BOSS, BOSS_DONE, FIRE_WAVE, FIRE_WAVE_SOUND, MOON_WAVE, MOON_WAVE_SOUND, MOON_SAFESPOT, FLAME_WALL, SUN_TELEPORT,
  MOON_TELEPORT, SEQ, SPOT, PROJECTILE, ARENA, CENTRE, HITPOINTS, ENRAGE_HITPOINTS, ENRAGE_FLOOR, QUADRANT_DAMAGE,
  WAVE_DAMAGE, BLAST_DAMAGE, TRIPLE_DAMAGE, ITZLA_MAX_HIT, QUADRANTS, fights,
};
