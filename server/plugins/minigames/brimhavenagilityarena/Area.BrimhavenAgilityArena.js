"use strict";

/**
 * The arena itself: an Area on plane 3 so only players in it pay for the work. The obstacles
 * with no click option (floor spikes, pressure pads, spinning blades, the darts) are walked into:
 * a player who ends a tick on a trap span's tile is carried over the whole span in one go, the
 * way they were heading, and paid the obstacle's XP once (rsprox 1735, 1738, 4308, 75).
 */

const Shared = require("./Shared.BrimhavenAgilityArena");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

/** The trap jump: anim 1115 with a 30-49 cycle exact move over the span (rsprox 1735, 4308). */
const TRAP_JUMP = { ANIM: 1115, DELAY: 20, SPEED: [30, 49] };
/** Sounds as captured: pad 1379, spikes 1381, blades 1377 then 2469 (rsprox 1735, 4308, 75). */
const JUMP_SOUND = { PRESSURE_PAD: 1379, FLOOR_SPIKES: 1381, SPINNING_BLADES: 1377 };
const BLADES_AFTER_SOUND = 2469;
/** Knocked back a tile: blades 1114 delay 11 (rsprox 4308), darts 1114 delay 25 (rsprox 1735). */
const KNOCKBACK = { ANIM: 1114, BLADES_DELAY: 11, DARTS_DELAY: 25, BLADES_SPEED: [30, 60], DARTS_SPEED: [44, 74] };
const BLADES_HIT_SOUND = 1376;
const DARTS_HIT_SOUND = 1382;
const SPIKES_HIT_SOUND = 1383;
/** rsprox 1735: pressure-pad tile graphic and darts projectile. */
const PRESSURE_PAD_GRAPHIC = 271;
const DARTS_PROJECTILE = 270;
/** The dodge: sound 1378, then anim 1110 (delay 70) and five ticks' wait (rsprox 1735, 1738). */
const DART_DODGE = { SOUND: 1378, ANIM: 1110, DELAY: 70, HOLD: 5 };
/** rsprox 1102/1735/1738/4308: three decoration ticks, then four of solid 3567 (cache seq 1103). */
const SAW = { FIRST: 3568, SECOND: 3569, ANIMATED: 3567, PERIOD: 7, START: 3, SOUND: 1386, HIT_SOUND: 1393, ANIM: 846 };
const SAW_PAIRS = [
  { x: 2761, y: 9584, dx: 0, dy: 1, face: 2 },
  { x: 2783, y: 9551, dx: 0, dy: 1, face: 2 },
  { x: 2788, y: 9579, dx: 1, dy: 0, face: 3 },
];
const SAW_MESSAGE = "You were hit by the saw blade!";
const SPINNING_BLADE_ANIM = 1107;
/** Cache sequence 1111 activates the spikes; loc 3582 defaults to idle sequence 1112. */
const FLOOR_SPIKE_ANIM = 1111;
let sawPairs = [];

function setSawRaised(pair, raised) {
  if (pair.raised === raised) return;
  const { ObjectManager } = Shared.core();
  if (raised) {
    ObjectManager.deregister(pair.first, true);
    ObjectManager.deregister(pair.second, true);
    ObjectManager.register(pair.animated, true);
  } else {
    ObjectManager.deregister(pair.animated, true);
    ObjectManager.register(pair.first, true);
    ObjectManager.register(pair.second, true);
  }
  pair.raised = raised;
}

function startBlades() {
  stopBlades();
  const { RegionManager, MapObjects, GameObject, Location } = Shared.core();
  for (const pair of SAW_PAIRS) {
    RegionManager.loadMapFiles(pair.x, pair.y, false);
    const first = MapObjects.get(SAW.FIRST, new Location(pair.x, pair.y, Shared.ARENA_PLANE), null);
    const second = MapObjects.get(SAW.SECOND, new Location(pair.x + pair.dx, pair.y + pair.dy, Shared.ARENA_PLANE), null);
    if (!first || !second) continue;
    const state = { ...pair, first, second, raised: false,
      animated: new GameObject(SAW.ANIMATED, first.getLocation().clone(), 10, pair.face, null) };
    sawPairs.push(state);
    setSawRaised(state, Shared.cycle.tick % SAW.PERIOD >= SAW.START);
  }
}

function stopBlades() {
  for (const pair of sawPairs) setSawRaised(pair, false);
  sawPairs = [];
}

function sawDamage({ player }) {
  if (Shared.isInArena(player)) Shared.hit(player, Shared.trapDamage(player.getHitpoints()));
}

/** The world task precedes player movement: inspect the last pre-transition tile, without a latch. */
function tickBlades() {
  const phase = Shared.cycle.tick % SAW.PERIOD;
  if (phase !== 0 && phase !== SAW.START) return;
  for (const pair of sawPairs) setSawRaised(pair, phase === SAW.START);
  if (phase !== SAW.START) return;
  for (const player of Shared.sessions.keys()) {
    if (!player.isRegistered() || !Shared.isInArena(player) || player.getPrivateArea()) continue;
    const at = player.getLocation();
    for (const pair of sawPairs) {
      // rsprox 1102: synth 1386 at distances 1–5, absent at 6–17. Neither loc nor seq owns a sound.
      if (Math.max(Math.abs(at.getX() - pair.x), Math.abs(at.getY() - pair.y)) <= 5) {
        player.getPacketSender().sendSoundEffect(SAW.SOUND, 1, 0);
      }
      const first = at.equals(pair.first.getLocation());
      if (!first && !at.equals(pair.second.getLocation())) continue;
      if (player.getHitpoints() <= 0 || ObstacleRunner.isBusy(player)) continue;
      const offset = first ? -1 : 2;
      ObstacleRunner.run({ player }, [
        { msg: { spam: SAW_MESSAGE } }, { sound: SAW.HIT_SOUND },
        { move: [pair.x + pair.dx * offset, pair.y + pair.dy * offset, Shared.ARENA_PLANE],
          anim: SAW.ANIM, delay: 30, speed: [30, 56], ticks: 1 },
        { run: sawDamage },
      ], { keepAnimation: true });
    }
  }
}

function animateSpinningBlade({ object }) {
  object.performAnimation(new (Shared.core().Animation)(SPINNING_BLADE_ANIM));
}

function animateFloorSpikes({ player, core, pos }) {
  const area = player.getPrivateArea?.() ?? null;
  const object = core.MapObjects.get(Shared.OBJECTS.FLOOR_SPIKES, new core.Location(pos.x, pos.y, pos.z), area);
  if (object?.getType() === 10 && object.getPrivateArea() === area) {
    object.performAnimation(new core.Animation(FLOOR_SPIKE_ANIM));
  }
}

function animatePressurePad({ player, core, pos }, delay) {
  player.getPacketSender().sendGlobalGraphic(
    core.Graphic.delayed(PRESSURE_PAD_GRAPHIC, delay),
    new core.Location(pos.x, pos.y, pos.z),
  );
}

function fireDartProjectile({ player, core, pos }, span, dir, hit) {
  // The darts fire from ahead of the runner. On a dodge, they keep flying past the trap.
  const entry = dir > 0 ? span.from : span.to;
  const start = new core.Location(...spanTile(span, entry + dir * 6), pos.z);
  const end = new core.Location(...spanTile(span, hit ? entry : entry - dir * 2), pos.z);
  new core.Projectile(start, end, hit ? player : null, DARTS_PROJECTILE,
    0, hit ? 25 : 150, 0, 10, player.getPrivateArea?.() ?? null,
  ).withAngle(2).withProgress(40).sendProjectile();
}

function createArea() {
  const { Area, Boundary } = Shared.core();
  class BrimhavenAgilityArena extends Area {
    hidesFollowers() {
      return true;
    }

    followerRefusal = "You can't have a follower here.";

    process(mobile) {
      processPlayer(mobile);
    }

    postEnter(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      const state = Shared.stateOf(player);
      state.lastTile = null;
      state.lastAt = null;
      Shared.setObstacleHighlights(player, true);
      Shared.sendArrow(player);
    }

    postLeave(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      // The tag lock outlives a visit: only logout clears it. The arrow does not.
      const state = Shared.stateOf(player);
      state.lastTile = null;
      state.lastAt = null;
      Shared.setObstacleHighlights(player, false);
      player.getPacketSender().clearHintArrow?.();
    }
  }
  return new BrimhavenAgilityArena([
    new Boundary(Shared.ARENA.minX, Shared.ARENA.maxX, Shared.ARENA.minY, Shared.ARENA.maxY, Shared.ARENA_PLANE),
  ]);
}

/** Checks the tile the player ended the tick on; a trap span sets off its obstacle once. */
/**
 * The bats round the arena hang over ground nothing walks on, and live's wander it freely
 * (rsprox 1735, 1738). Flagged as they come into view: spawns load region by region.
 */
const GIANT_BAT = 5791;
function fly(player) {
  for (const npc of player.getLocalNpcs?.() ?? []) {
    if (npc.getId() === GIANT_BAT) npc.setFlag("movement:flying");
  }
}

function processPlayer(mobile) {
  if (!mobile.isPlayer()) return;
  const player = mobile.getAsPlayer();
  fly(player);
  const at = player.getLocation();
  const key = Shared.tileKey(at.getX(), at.getY());
  const state = Shared.stateOf(player);
  if (state.lastTile === key) return;
  const previous = state.lastAt;
  state.lastTile = key;
  state.lastAt = { x: at.getX(), y: at.getY() };
  if (at.getZ() !== Shared.ARENA_PLANE || ObstacleRunner.isBusy(player)) return;
  const span = Shared.trapSpanAt(at.getX(), at.getY());
  if (span) stepTrap(player, span, previous);
}

/**
 * Which way along the span the player is going: from the tile they came from, or, entering it
 * from the side, away from the nearer end.
 */
function heading(span, at, previous) {
  const along = span.axis === "x" ? at.x : at.y;
  if (previous) {
    const before = span.axis === "x" ? previous.x : previous.y;
    if (before !== along) return Math.sign(along - before);
  }
  return along - span.from <= span.to - along ? 1 : -1;
}

function spanTile(span, along) {
  return span.axis === "x" ? [along, span.at] : [span.at, along];
}

/** The jump, knock-back or dart dodge for a trap, as rsprox captured each. */
function trapSteps(player, span, outcome, dir) {
  const at = player.getLocation();
  const z = at.getZ();
  const along = span.axis === "x" ? at.getX() : at.getY();
  const past = spanTile(span, dir > 0 ? span.to + 1 : span.from - 1);
  const back = spanTile(span, along - dir);
  // Traps go off the tick after the player stops on them.
  const steps = [{ wait: 1 }];
  if (span.kind === "DARTS") {
    if (outcome === "pass") {
      const next = spanTile(span, dir > 0 ? span.to : span.from);
      const walk = next[0] === at.getX() && next[1] === at.getY() ? [past] : [next, past];
      steps.push(
        { sound: DART_DODGE.SOUND }, { wait: 1 }, { run: (ctx) => fireDartProjectile(ctx, span, dir, false) },
        { anim: DART_DODGE.ANIM, delay: DART_DODGE.DELAY }, { wait: DART_DODGE.HOLD },
        { walk },
      );
    } else {
      steps.push(
        { sound: DARTS_HIT_SOUND }, { run: (ctx) => fireDartProjectile(ctx, span, dir, true) },
        { move: [...back, z], anim: KNOCKBACK.ANIM, delay: KNOCKBACK.DARTS_DELAY, speed: KNOCKBACK.DARTS_SPEED, ticks: 1 },
        { wait: 1 },
        { msg: { spam: Shared.DARTS_FAIL_MESSAGE } },
        { run: () => {
          Shared.hit(player, Shared.trapDamage(player.getHitpoints()));
          Shared.drainAgility(player, 2);
        } },
      );
    }
    return steps;
  }
  if (outcome === "fail" && span.kind === "SPINNING_BLADES") {
    steps.push(
      { move: [...back, z], anim: KNOCKBACK.ANIM, delay: KNOCKBACK.BLADES_DELAY, speed: KNOCKBACK.BLADES_SPEED, ticks: 1 },
      { run: animateSpinningBlade },
      { msg: { spam: Shared.BLADES_FAIL_MESSAGE } },
      { sound: BLADES_HIT_SOUND },
      { wait: 1 },
      { run: () => Shared.hit(player, Shared.trapDamage(player.getHitpoints())) },
    );
    return steps;
  }
  if (outcome === "fail") {
    // Floor spikes: rsprox 75 13586-13588, knocked back a tile as they rise, hit two ticks later.
    // ponytail: no capture shows a pressure pad failing; same knock-back with its own rocks, no
    // message or hit sound until one does.
    const spikes = span.kind === "FLOOR_SPIKES";
    // The cues share the knock-back's tick, so they go before the move (which waits a tick).
    steps.push(
      { run: spikes ? animateFloorSpikes : (ctx) => animatePressurePad(ctx, 0) },
      ...(spikes ? [{ msg: { spam: Shared.SPIKES_FAIL_MESSAGE } }, { sound: SPIKES_HIT_SOUND }] : []),
      { move: [...back, z], anim: KNOCKBACK.ANIM, delay: KNOCKBACK.BLADES_DELAY, speed: KNOCKBACK.BLADES_SPEED, ticks: 1 },
      { wait: 1 },
      { run: () => Shared.hit(player, Shared.trapDamage(player.getHitpoints())) },
    );
    return steps;
  }
  steps.push({ sound: JUMP_SOUND[span.kind], delay: 20 });
  if (span.kind === "SPINNING_BLADES") {
    // XP lands three ticks after the jump (rsprox 4308 2177 -> 2180).
    steps.push(
      { move: [...past, z], anim: TRAP_JUMP.ANIM, delay: TRAP_JUMP.DELAY, speed: TRAP_JUMP.SPEED, ticks: 1 },
      { run: animateSpinningBlade },
      { sound: BLADES_AFTER_SOUND, delay: 30 },
      { wait: 2 },
    );
  } else if (span.kind === "FLOOR_SPIKES") {
    // rsprox 1735 (Leagues): jump 664 -> entry spike 1111 at 665; landing/XP stay at jump+2.
    steps.push(
      { move: [...past, z], anim: TRAP_JUMP.ANIM, delay: TRAP_JUMP.DELAY, speed: TRAP_JUMP.SPEED, ticks: 0 },
      { wait: 1 }, { run: animateFloorSpikes }, { wait: 1 }, { tele: [...past, z] },
    );
  } else {
    // Pads: the rocks play at take-off and again on landing (rsprox 1735 350 -> 352).
    steps.push(
      { run: (ctx) => animatePressurePad(ctx, 20) },
      { move: [...past, z], anim: TRAP_JUMP.ANIM, delay: TRAP_JUMP.DELAY, speed: TRAP_JUMP.SPEED, ticks: 2 },
      { run: (ctx) => animatePressurePad(ctx, 0) },
    );
  }
  return steps;
}

/**
 * Rolls a trap and plays it. Below the obstacle's level the player is told and always fails. The
 * pressure pads pay twice in a row, then nothing for eight ticks (Wiki, 2024); they still jump.
 */
function stepTrap(player, span, previous = null) {
  const kind = span.kind;
  const state = Shared.stateOf(player);
  const requirement = Shared.OBSTACLE_LEVEL[kind];
  const level = Shared.agilityLevel(player);
  // Wiki: the level is "required to pass", so below it the trap always catches the player.
  const underLevel = level < requirement;
  if (underLevel) player.sendMessage(Shared.levelRefusal(requirement));
  let pays = true;
  if (kind === "PRESSURE_PAD" && !underLevel) {
    if (Shared.cycle.tick < state.padCooldownUntil) {
      pays = false;
    } else {
      state.padUses = (state.lastTrap === kind ? state.padUses : 0) + 1;
      if (state.padUses >= Shared.PRESSURE_PAD_USES) {
        state.padUses = 0;
        state.padCooldownUntil = Shared.cycle.tick + Shared.PRESSURE_PAD_COOLDOWN_TICKS;
      }
    }
  }
  state.lastTrap = kind;
  const outcome = !underLevel && Shared.trapRoll(player, kind, rollTrap(kind, level)) ? "pass" : "fail";
  const at = player.getLocation();
  const dir = heading(span, { x: at.getX(), y: at.getY() }, previous);
  const core = Shared.core();
  const context = { player, core, pos: { x: at.getX(), y: at.getY(), z: at.getZ() } };
  if (span.object) {
    const [x, y, face] = span.object;
    context.object = new core.GameObject(Shared.OBJECTS.SPINNING_BLADES, new core.Location(x, y, Shared.ARENA_PLANE), 10, face, null);
  }
  ObstacleRunner.run(context, trapSteps(player, span, outcome, dir), {
    agility: true,
    onFinish: (completed) => {
      if (completed && outcome === "pass" && pays) Shared.addObstacleXp(player, kind);
    },
  });
  return outcome;
}

/**
 * The darts and blades use the Wiki's success charts. Floor spikes stop failing at 50 (Wiki);
 * `ponytail:` below that, and for the pads, the Wiki has no chart, so the darts chart stands in.
 */
function rollTrap(kind, level) {
  // No obstacle fails at 99 (Wiki, 23 February 2017).
  if (level >= 99) return true;
  if (kind === "SPINNING_BLADES") {
    return Shared.roll(Shared.successChance(Shared.BLADES_SUCCESS.low, Shared.BLADES_SUCCESS.high, level));
  }
  if (kind === "FLOOR_SPIKES" && level >= Shared.FLOOR_SPIKES_NEVER_FAIL) return true;
  return Shared.roll(Shared.successChance(Shared.DARTS_SUCCESS.low, Shared.DARTS_SUCCESS.high, level));
}

module.exports = (api) => {
  api.registerArea(createArea());
};
module.exports.createArea = createArea;
module.exports.processPlayer = processPlayer;
module.exports.stepTrap = stepTrap;
module.exports.trapSteps = trapSteps;
module.exports.heading = heading;
module.exports.rollTrap = rollTrap;
module.exports.startBlades = startBlades;
module.exports.stopBlades = stopBlades;
module.exports.tickBlades = tickBlades;
module.exports.SAW = SAW;
module.exports.SAW_PAIRS = SAW_PAIRS;
