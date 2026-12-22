"use strict";

/**
 * Crossing the maze's obstacles, as the user's recordings show them (docs/rogues-den.md): the
 * contortion bars, the two kinds of ledge, pendulums and blades, the one-way grills, the
 * passageways and disarming a trap. Each is a step list for the Agility obstacle runner, which
 * holds the player meanwhile. A drain the player cannot afford ends the run (Wiki: Rogues' Den);
 * only the contortion bars refuse instead, with a message (Wiki: Contortion Bars).
 */
const Obstacles = require("../../skills/agility/ObstacleRunner.Agility");
const Common = require("./Common.RoguesDen");
const Run = require("./Run.RoguesDen");

/** Cache sequences (roguesden_*, rogue_*, agilityarena_*). */
const ANIM = {
  contortion: 2240, dive: 1115, balance: 762, spiked: 1113, choke: 2241, explosion: 2242, spring: 2239, crushed: 1379,
  disarmFloor: 2244, disarmWall: 2246,
  // [left-hand travel, right-hand travel] along the wall being faced.
  handholdsFirst: [1121, 1117], handholdsMiddle: [1122, 1118], handholdsLast: [1124, 1120],
};
const LOC_ANIM = {
  bladeSpin: 1103, floorSpikes: 1111, wallSpikes: 2195, gas: 2200, explosion: 2202, spring: 2207, saw: 2208, scythe: 2197,
  crush: 2211,
};
const SOUND = {
  squeeze: 1241, dive: 1233, blades: 1234, grate: 84, balance: 2470, disarm: 2387,
  grab: 2456, swing: 2459, letGo: 2460, spiked: 1383, gas: 1150, crusher: 1182, crushed: 1181,
};
const DIVE_DELAY = 10;
const GRATE_TICKS = 2;
const PASSAGE_TILES = 4;

/** An arrival takes its own tick: the obstacle starts on the next one. */
function settleStep(player) {
  return player.getMovementQueue().didMoveThisCycle() ? [{ wait: 1 }] : [];
}

function runFor(event) {
  event.handled = true;
  const run = Run.runOf(event.player);
  return run && !run.exit && !Obstacles.isBusy(event.player) ? run : null;
}

function animateLoc(object, id) {
  const { Animation } = Common.core();
  object.performAnimation(new Animation(id));
}

/** Starts an exact move and places the player at its end on the same tick, as live sends it. */
function glide(to, options) {
  return [{ move: to, ticks: 0, ...options }, { tele: to, preserveForceMovement: true }];
}

function compass(dx, dy) {
  return dx > 0 ? "east" : dx < 0 ? "west" : dy > 0 ? "north" : "south";
}

/** Plays a crossing, remembered so that failing half-way can cut it short. */
function cross(run, context, steps, options) {
  run.crossing = Obstacles.run({ player: run.player, ...context }, steps, {
    agility: true,
    ...options,
    onFinish: () => { run.crossing = null; },
  });
}

/** One level of a ledge; with none left the player falls and is out. */
function ledgeDrain(run) {
  return { run: () => {
    if (run.drain("AGILITY", Common.DATA.drains.ledgeStep)) return;
    Run.leave(run.player, { lead: [{ anim: ANIM.spiked }] });
  } };
}

function contortionBars(event) {
  const { player, object } = event;
  const run = runFor(event);
  if (!run) return true;
  const at = object.getLocation();
  const here = player.getLocation();
  const dx = at.getX() - here.getX();
  const dy = at.getY() - here.getY();
  if (Math.abs(dx) + Math.abs(dy) !== 1) return true;
  if (Common.level(player, "AGILITY") < Common.DATA.drains.contortionBars) {
    player.sendMessage(Common.message("noAgility"));
    return true;
  }
  // The one obstacle that starts on the tick the player reaches it.
  run.drain("AGILITY", Common.DATA.drains.contortionBars);
  cross(run, { object }, [
    { sound: SOUND.squeeze },
    ...glide([at.getX() + dx, at.getY() + dy], { anim: ANIM.contortion, speed: [30, 94], dir: compass(dx, dy) }),
    // Live walks again five ticks on, from a click made after the fourth.
    { wait: 4 },
  ], { keepAnimation: true });
  return true;
}

/**
 * Both ledges cost a level for each tile after the first. Handholds move a tile every two ticks,
 * facing the wall; the balancing ledge is walked.
 */
function ledge(event) {
  const { player, object } = event;
  const run = runFor(event);
  const group = Common.ledges.get(Common.keyOf(object.getLocation()))?.group;
  if (!run || !group) return true;
  const here = player.getLocation();
  const handholds = object.getId() === Common.ids.ledgeHandholds;
  const [position, min, max, lane, line] = handholds
    ? [here.getX(), group.minX, group.maxX, here.getY(), group.minY]
    : [here.getY(), group.minY, group.maxY, here.getX(), group.minX];
  if (lane !== line || (position !== min - 1 && position !== max + 1)) return true;
  const direction = position < min ? 1 : -1;
  const tiles = Array.from({ length: max - min + 2 }, (_, step) => position + direction * (step + 1));
  const steps = [...settleStep(player), { face: [object.getLocation().getX(), object.getLocation().getY()] }, { wait: 1 }];
  if (handholds) {
    // Facing south (rotation 3) going west, or north going east, is right-hand travel.
    const hand = (group.face === 3) === (direction < 0) ? 1 : 0;
    const dir = group.face === 3 ? "south" : "north";
    tiles.forEach((x, index) => {
      const first = index === 0;
      const last = index === tiles.length - 1;
      const anim = first ? ANIM.handholdsFirst : last ? ANIM.handholdsLast : ANIM.handholdsMiddle;
      steps.push({ sound: first ? SOUND.grab : last ? SOUND.letGo : SOUND.swing });
      steps.push(...glide([x, line], { anim: anim[hand], speed: first ? [0, 60] : [46, 60], dir }));
      if (!first && !last) steps.push(ledgeDrain(run));
      steps.push({ wait: 2 });
    });
  } else {
    steps.push({ render: ANIM.balance });
    tiles.forEach((y, index) => {
      steps.push({ walk: [[line, y]], arrive: true }, { sound: SOUND.balance });
      if (index > 0) steps.push(ledgeDrain(run));
      steps.push({ wait: 1 });
    });
  }
  cross(run, { object }, steps, { busyVarbit: true });
  return true;
}

/**
 * Standing against a pendulum or blade carries the player two tiles across it, and off a
 * three-tile one. A floor blade takes a tick longer to start and spins behind them.
 * Ours: the saws and wall blades, which no recording crosses, use the pendulum's dive.
 */
function dive(run, crossing) {
  const { player } = run;
  const here = player.getLocation();
  const position = crossing.axis === 0 ? here.getX() : here.getY();
  if (position !== crossing.min && position !== crossing.max) return;
  const direction = position === crossing.min ? 1 : -1;
  const tile = (steps) => (crossing.axis === 0
    ? [here.getX() + direction * steps, here.getY()]
    : [here.getX(), here.getY() + direction * steps]);
  const { ids, DATA } = Common;
  const { drain, spin = null } = {
    [ids.pendulum]: { drain: DATA.drains.pendulum },
    [ids.floorBlade]: { drain: DATA.drains.floorBlade, spin: LOC_ANIM.bladeSpin },
    [ids.wallBlade]: { drain: DATA.drains.wallBlade, spin: LOC_ANIM.scythe },
    [ids.wallSaw]: { drain: DATA.drains.wallSaw, spin: LOC_ANIM.saw },
  }[crossing.id];
  if (!run.drain("AGILITY", drain)) {
    Run.leave(player, { lead: [{ anim: ANIM.spiked }] });
    return;
  }
  const blade = crossing.id === ids.floorBlade;
  const steps = [
    ...(blade ? [{ wait: 1 }] : []),
    { sound: blade ? SOUND.blades : SOUND.dive, delay: DIVE_DELAY },
    ...glide(tile(2), {
      anim: ANIM.dive, delay: DIVE_DELAY, speed: [0, 49],
      dir: crossing.axis === 0 ? compass(direction, 0) : compass(0, direction),
    }),
    { wait: 1 },
    ...(spin ? [{ run: () => animateLoc(crossing.object, spin) }] : []),
    { wait: 1 },
  ];
  if (crossing.max - crossing.min === 2) steps.push({ walk: [tile(3)], arrive: true }, { wait: 1 });
  cross(run, { object: crossing.object }, steps, { busyVarbit: true, keepAnimation: true });
}

/** The grate drops for two ticks behind whoever went through (the grills and the maze doorway). */
function shutBehind(player, object) {
  player.getPacketSender().sendSoundEffect(SOUND.grate, 1, 0);
  Common.showBriefly(object, Common.ids.grillShut, object.getLocation(), object.getType(), object.getFace(), GRATE_TICKS);
}

/** Grills open one way: from their own tile out across the edge they stand on (Wiki: Grill). */
function grill(event) {
  const { player, object } = event;
  if (!runFor(event)) return true;
  const at = object.getLocation();
  const here = player.getLocation();
  const [dx, dy] = Common.FACING[object.getFace() & 3];
  const [x, y] = [at.getX() - here.getX(), at.getY() - here.getY()];
  // A wall can also be reached from the tile beside it along the same wall: step over first.
  const beside = Math.abs(x) + Math.abs(y) === 1 && x * dx + y * dy === 0
    && player.getMovementQueue().canWalk(x, y);
  if (!beside && !here.equals(at)) {
    // Ours: no recording tries a grill from its far side.
    player.sendMessage("Nothing interesting happens.");
    return true;
  }
  Obstacles.run({ player, object }, [
    ...settleStep(player),
    ...(beside ? [{ walk: [[at.getX(), at.getY()]], arrive: true }, { wait: 1 }] : []),
    { run: () => shutBehind(player, object) },
    { walk: [[at.getX() + dx, at.getY() + dy]], arrive: true },
    { wait: 1 },
    { face: [at.getX(), at.getY()] },
  ]);
  return true;
}

/** A passageway places the player four tiles on, past its partner. */
function passage(event) {
  const { player, object } = event;
  if (!runFor(event)) return true;
  const at = object.getLocation();
  const [dx, dy] = Common.FACING[object.getFace() & 3];
  const outside = [at.getX() + dx, at.getY() + dy];
  const to = [outside[0] - dx * PASSAGE_TILES, outside[1] - dy * PASSAGE_TILES];
  Obstacles.run({ player, object }, [...settleStep(player), { tele: to }, { wait: 1 }]);
  return true;
}

/** The 80 Thieving doors. Ours: no recording picks one, so the player just steps through. */
function shortcutDoor(event) {
  const { player, object } = event;
  const run = runFor(event);
  if (!run) return true;
  if (Common.maxLevel(player, "THIEVING") < 80) {
    player.sendMessage(Common.message("shortcutLevel"));
    return true;
  }
  const at = object.getLocation();
  const here = player.getLocation();
  const [dx, dy] = Common.FACING[object.getFace() & 3];
  const inside = here.equals(at);
  if (!inside && (here.getX() !== at.getX() + dx || here.getY() !== at.getY() + dy)) return true;
  if (!run.drain("THIEVING", Common.DATA.drains.shortcutDoor)) {
    Run.leave(player);
    return true;
  }
  player.sendMessage("You pick the lock.");
  Obstacles.run({ player, object }, [
    ...settleStep(player),
    { walk: [inside ? [at.getX() + dx, at.getY() + dy] : [at.getX(), at.getY()]], arrive: true },
    { wait: 1 },
  ]);
  return true;
}

/**
 * Searching a trap disarms it and steps the player onto it, where it stays safe until they move
 * off. Recorded on the crushers only; ours: the other traps do the same, with the cache's
 * floor-disarm animation for floor ones.
 */
function searchTrap(event) {
  const { player, object } = event;
  if (String(event.option).toLowerCase() !== "search") return false;
  const run = runFor(event);
  const trap = run && Common.trapFor(object);
  if (!trap || trap.tiles.length === 0) return true;
  const here = player.getLocation();
  const distance = ([x, y]) => Math.max(Math.abs(x - here.getX()), Math.abs(y - here.getY()));
  const tile = trap.tiles.reduce((best, next) => (distance(next) < distance(best) ? next : best));
  const key = Common.tileKey(...tile);
  if (distance(tile) > 1 || run.safeTile === key) return true;
  if (!run.drain("THIEVING", Common.DATA.drains.trap)) {
    // Ours: the trap they fumble is what gets them.
    springTrap(run, trap, 1);
    return true;
  }
  Obstacles.run({ player, object }, [
    ...settleStep(player),
    { face: [object.getLocation().getX(), object.getLocation().getY()] },
    { anim: trap.wall ? ANIM.disarmWall : ANIM.disarmFloor },
    { sound: SOUND.disarm },
    { wait: 2 },
    { msg: { spam: Common.message("disarmTrap") } },
    { run: () => { run.safeTile = key; } },
    { walk: [[tile[0], tile[1]]], arrive: true },
    { wait: 1 },
  ], { busyVarbit: true });
  return true;
}

/** Spikes through the floor: the message, the player's animation, the spikes and their synth. */
function hurtSteps(object, messageKey) {
  return [
    { msg: { spam: Common.message(messageKey) } },
    { anim: ANIM.spiked },
    { sound: SOUND.spiked },
    { run: () => animateLoc(object, LOC_ANIM.floorSpikes) },
  ];
}

/**
 * A crusher and the one facing it two tiles on (5032 r1 and 5034 r3) close together: rsprox 920449
 * tick 28246 animates both, whichever of the two corridor tiles the player stood on.
 */
function crusherPair(trap) {
  const at = trap.object.getLocation();
  const face = trap.object.getFace() & 3;
  const [dx, dy] = Common.FACING[face];
  const facing = (Common.objectsById.get(trap.id) ?? []).find((other) => other !== trap.object
    && (other.getFace() & 3) === ((face + 2) & 3) && other.getLocation().getZ() === at.getZ()
    && other.getLocation().getX() === at.getX() + 2 * dx && other.getLocation().getY() === at.getY() + 2 * dy);
  return facing ? [trap.object, facing] : [trap.object];
}

/**
 * A trap going off under the player. Floor spikes, gas, wall spikes and crushers are recorded
 * (wall spikes and crushers: rsprox 920449 ticks 9176 and 28246); ours: springs and explosives,
 * from the cache's sequences named for them, without a synth.
 */
function springTrap(run, trap, delay) {
  const { ids, DATA } = Common;
  const [anim, locAnim, sounds = []] = {
    [ids.floorSpikes]: [ANIM.spiked, LOC_ANIM.floorSpikes, [SOUND.spiked]],
    [ids.floorSpring]: [ANIM.spring, LOC_ANIM.spring],
    [ids.floorExplosive]: [ANIM.explosion, LOC_ANIM.explosion],
    [ids.wallSpikes]: [ANIM.spiked, LOC_ANIM.wallSpikes, [SOUND.spiked]],
    [ids.wallGas]: [ANIM.choke, LOC_ANIM.gas, [SOUND.gas]],
    [ids.wallCrusher]: [ANIM.crushed, LOC_ANIM.crush, [SOUND.crusher, SOUND.crushed]],
  }[trap.id];
  const locs = trap.id === ids.wallCrusher ? crusherPair(trap) : [trap.object];
  // Wiki (Temporary skill drain): a crusher that gets the player takes 5 Agility too.
  if (trap.id === ids.wallCrusher) run.drain("AGILITY", DATA.drains.wallCrusherFail);
  Run.leave(run.player, { lead: [
    { wait: delay },
    { msg: { spam: Common.message(trap.wall ? "wallTrap" : "floorTrap") } },
    { anim },
    ...(locAnim ? [{ run: () => locs.forEach((object) => animateLoc(object, locAnim)) }] : []),
    ...sounds.map((sound) => ({ sound })),
  ] });
}

module.exports = {
  ANIM, settleStep, shutBehind, hurtSteps, contortionBars, ledge, dive, grill, passage, shortcutDoor, searchTrap, springTrap,
};
