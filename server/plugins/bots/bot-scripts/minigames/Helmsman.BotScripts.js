"use strict";

// Steering a boat round marks at full sail. A boat turns one of its 16 headings a tick and never stops for it, so one that only points at
// the next mark circles it for good; this looks some ticks ahead for the turns that take it past the marks to come soonest.

const FINE = 128;
const HEADINGS = 16;
const HEADING_ANGLE = 128;
/** How far ahead it looks (a full circle takes 16 ticks), and how many of the best courses it keeps for each of those ticks. */
const AHEAD = 16;
const KEEP = 70;
const TURNS = [0, 1, -1];
/** A skiff's hull, two tiles by five, in half-tile samples from its middle: beside it, and along it. */
const BEAM = [-0.75, -0.25, 0.25, 0.75];
const LENGTH = [-2.25, -1.75, -1.25, -0.75, -0.25, 0.25, 0.75, 1.25, 1.75, 2.25];
/** A move is made in steps of half a tile at most. */
const STEP = 0.5;
/** Water too narrow for comfort counts for so many tiles. */
const TIGHT = 4;
/** Moving less than this it lies still. */
const STILL = 0.05;
/** The places on a tick's way where a mark may be passed. */
const WAYPOINTS = [0.25, 0.5, 0.75, 1];
const NEIGHBOURS = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];

/** Heading 0 is south, 4 west, 8 north, 12 east. */
const FORWARD = Array.from({ length: HEADINGS }, (_, heading) => ({ x: -Math.sin((heading * Math.PI) / 8), y: -Math.cos((heading * Math.PI) / 8) }));

/** The hull's samples from the boat's middle, by heading. */
const HULL = FORWARD.map(({ x: fx, y: fy }) => LENGTH.flatMap((along) => BEAM.map((beside) => ({ x: fx * along + fy * beside, y: fy * along - fx * beside }))));

/** A sea chart from `queries.seaMap`: where a hull may lie, and how many tiles a mark is off by water. */
function chart({ minX, minY, rows }) {
  const width = rows[0].length;
  const height = rows.length;
  const open = (x, y) => rows[y - minY]?.[x - minX] === "~";
  const roomy = (x, y) => open(x, y) && NEIGHBOURS.every(([dx, dy]) => open(x + dx, y + dy));
  /** Steps to a mark over roomy water, from any open tile (-1 where no water leads there). */
  const distances = ([markX, markY]) => {
    const far = new Int32Array(width * height).fill(-1);
    const spread = (queue, enters, step) => {
      for (let i = 0; i < queue.length; i++) {
        const x = (queue[i] % width) + minX, y = Math.floor(queue[i] / width) + minY;
        for (const [dx, dy] of NEIGHBOURS) {
          const next = (y + dy - minY) * width + x + dx - minX;
          if (!enters(x + dx, y + dy) || far[next] >= 0) continue;
          far[next] = far[queue[i]] + step;
          queue.push(next);
        }
      }
      return queue;
    };
    const mark = (markY - minY) * width + markX - minX;
    far[mark] = 0;
    // Then out from there into the water close by the rocks, where a boat may still find itself.
    spread(spread([mark], roomy, 1), open, TIGHT);
    return (x, y) => (x < minX || y < minY || x >= minX + width || y >= minY + height ? -1 : far[(y - minY) * width + x - minX]);
  };
  return { open, distances };
}

/** Whether the hull may lie there coming from `from`: water it covers already does not stop it. */
function fits(sea, x, y, heading, from) {
  let before = null;
  return HULL[heading].every((part) => {
    const tx = Math.floor(x + part.x), ty = Math.floor(y + part.y);
    if (sea.open(tx, ty)) return true;
    before ??= new Set(HULL[from.heading].map((was) => `${Math.floor(from.x + was.x)},${Math.floor(from.y + was.y)}`));
    return before.has(`${tx},${ty}`);
  });
}

/** Where a move brings the boat, in half-tile steps, or null when something is in the way. */
function moved(sea, { x, y, heading }, dx, dy) {
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / STEP);
  let at = { x, y, heading };
  for (let i = 1; i <= steps; i++) {
    const next = { x: x + (dx * i) / steps, y: y + (dy * i) / steps, heading };
    if (!fits(sea, next.x, next.y, heading, at)) return null;
    at = next;
  }
  return at;
}

/** A tick under sail with a turn: as a boat goes, along the coast by one axis when the whole way is barred. */
function sail(sea, boat, turn, speed) {
  const heading = (boat.heading + turn + HEADINGS) % HEADINGS;
  if (turn && !fits(sea, boat.x, boat.y, heading, boat)) return null;
  const from = { x: boat.x, y: boat.y, heading };
  const dx = FORWARD[heading].x * speed, dy = FORWARD[heading].y * speed;
  return moved(sea, from, dx, dy) ?? moved(sea, from, 0, dy) ?? moved(sea, from, dx, 0);
}

/**
 * The heading to set now. `boat` is `{ x, y, heading, speed }` in tiles (and tiles a tick); `marks` are the ones to pass, in order, each
 * `{ at: [x, y], within, far, on }`: passed within so many tiles, `far(x, y)` its distance by water and `on` that from it to the next.
 * Null when no turn keeps it afloat: it has run aground.
 */
function steer(sea, boat, marks) {
  const left = marks.map(() => 0);
  for (let i = marks.length - 2; i >= 0; i--) left[i] = left[i + 1] + marks[i].on;
  let courses = [{ x: boat.x, y: boat.y, heading: boat.heading, next: 0, first: boat.heading, ticks: 0, far: 0 }];
  let best = null;
  for (let ahead = 1; ahead <= AHEAD; ahead++) {
    const found = new Map();
    for (const course of courses) {
      if (course.next >= marks.length) continue;
      for (const turn of TURNS) {
        const to = sail(sea, course, turn, boat.speed);
        if (!to || (Math.abs(to.x - course.x) < STILL && Math.abs(to.y - course.y) < STILL)) continue;
        const { x, y, heading } = to;
        let { next } = course;
        for (const part of WAYPOINTS) {
          const mark = marks[next];
          if (!mark) break;
          const px = Math.floor(course.x + (x - course.x) * part), py = Math.floor(course.y + (y - course.y) * part);
          if (Math.max(Math.abs(px - mark.at[0]), Math.abs(py - mark.at[1])) <= mark.within) next += 1;
        }
        const first = ahead === 1 ? heading : course.first;
        if (next >= marks.length) return first;
        const far = marks[next].far(Math.floor(x), Math.floor(y));
        if (far < 0) continue;
        const worth = far + left[next];
        const id = `${Math.round(x)},${Math.round(y)},${heading},${next}`;
        if (!found.has(id) || found.get(id).worth > worth) found.set(id, { x, y, heading, next, first, worth });
      }
    }
    if (!found.size) break;
    courses = [...found.values()].sort((a, b) => a.worth - b.worth).slice(0, KEEP);
    [best] = courses;
  }
  return best?.first ?? null;
}

module.exports = { FINE, HEADING_ANGLE, chart, steer };
