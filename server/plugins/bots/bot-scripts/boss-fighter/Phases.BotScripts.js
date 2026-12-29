"use strict";

// A boss that comes up in one of a few set orders (`phases` in its facts): which one it is following, told from the forms and places it
// has shown, and so what this phase brings and where to stand for it. Pure functions over plain data, like Cues.BotScripts.js.

const Cues = require("./Cues.BotScripts");

/** How far a player looks for a place to stand. */
const LOOK_TILES = 24;
/** A tile already in a cloud is taken only over a walk this much longer. */
const POOL_COST = 30;
/** A tile the phase after this one covers is as good as one so many tiles farther off. */
const LATER_COST = 6;

const newCourse = () => ({ index: -1, orders: null, key: null, roseAt: null, stand: null, standFor: null });

/** The phase an order has at an index: 0 is how the fight opens, or closes the order before it. */
const phaseAt = (phases, order, index, first) => (index === 0 ? (first ? phases.opening : phases.closing) : phases.orders[order][index - 1]);

const isPhase = (phase, body) => !!phase && phase.form === body.id && phase.at.x === body.x && phase.at.y === body.y;

/** Follows the boss: call every tick with its body as the client shows it. True when it has just come up. */
function follow(course, phases, body) {
  const key = `${body.id}@${body.x},${body.y}`;
  const rose = body.animation === phases.rises ? body.animationTick : null;
  if (course.key === key && (rose === null || rose === course.roseAt)) return false;
  course.key = key;
  if (rose !== null) course.roseAt = rose;
  const all = phases.orders.map((_, order) => order);
  if (course.index < 0) {
    course.orders = all;
    course.index = 0;
    course.opening = true;
    return true;
  }
  const index = course.index + 1;
  const next = course.orders.filter((order) => isPhase(phaseAt(phases, order, index, course.opening), body));
  if (next.length) {
    course.orders = next;
    course.index = index;
  } else if (course.orders.some((order) => index > phases.orders[order].length) && isPhase(phases.closing, body)) {
    course.orders = all;
    course.index = 0;
    course.opening = false;
  } else {
    // Lost count: from what it sees until the fight is over.
    course.orders = [];
    course.index = index;
  }
  return true;
}

/** What the phase so many after this one brings, over every order it can still be: the tiles it covers, and the style it starts taking turns with when they agree. */
function ahead(course, phases, steps) {
  const found = (course.orders ?? []).map((order) => {
    const index = course.index + steps;
    return index > phases.orders[order].length ? phases.closing : phaseAt(phases, order, index, course.opening);
  });
  if (!found.length) return null;
  const [one] = found;
  const covered = new Set(found.flatMap((phase) => phase.clouds.flatMap((corner) => Cues.bodyTiles(corner, phases.cloudTiles))));
  return {
    covered,
    turns: found.every((phase) => phase.turns === one.turns) ? one.turns : undefined,
    known: found.every((phase) => phase.form === one.form && phase.at.x === one.at.x && phase.at.y === one.at.y) ? one : null,
  };
}

/** The style of its next attack in a phase in which it takes turns, after the last one the player saw in it (none yet: the one it starts with); or null. */
const turnStyle = (phase, last) => (phase?.turns ? { ranged: "magic", magic: "ranged" }[last] ?? phase.turns : null);

/** Where to stand for a phase: in reach of the body, off what the phase covers, near, and rather clear in the next one too; the last answer while it still holds. Null when there is no such tile. */
function standTile(course, memory, { tick, me, corner, size, reach, blocked, phase, later, floor }) {
  const good = ({ x, y }) => !phase.covered.has(`${x},${y}`) && Cues.inReach({ x, y }, corner, size, reach);
  const key = `${course.index}:${corner.x},${corner.y}:${reach}`;
  if (course.stand && course.standFor === key && good(course.stand)) return course.stand;
  let best = null;
  for (const [at, steps] of Cues.walkable(me, blocked, LOOK_TILES)) {
    const [x, y] = at.split(",").map(Number);
    if (x < floor.minX || x > floor.maxX || y < floor.minY || y > floor.maxY || !good({ x, y })) continue;
    const score = steps + (memory.pools.has(at) ? POOL_COST : 0) + (later?.covered.has(at) ? LATER_COST : 0) + (Cues.landsOnIn(memory, { x, y }, tick) > 0 ? POOL_COST : 0);
    if (!best || score < best.score) best = { x, y, z: me.z, score };
  }
  course.stand = best && { x: best.x, y: best.y, z: best.z };
  course.standFor = key;
  return course.stand;
}

module.exports = { newCourse, follow, ahead, turnStyle, standTile };
