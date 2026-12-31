"use strict";

// The Pestilent Bloat: round the tank in the middle, always with it between the player and the Bloat, while that walks; at it with all it
// has once it lies down, and out of its sight again before it stomps.

const { act, from, keepUp, key, landing } = require("../raid/Stage.BotScripts");

const FLIES_COST = 15;
const STOMP_COST = 80;
const HAND_COST = 50;
/** So long after the first look its way round is known. */
const HALF = 2;

/** The Bloat's next tiles round the loop, a tick each: from where it is, the way it goes, so many steps a tick. */
function walkOf({ corners }, body, before, ticks) {
  const count = corners.length;
  const dx = Math.sign(body.x - before.x);
  const dy = Math.sign(body.y - before.y);
  const steps = Math.max(1, Math.abs(body.x - before.x), Math.abs(body.y - before.y));
  // The corner it heads for is the one on its line, further along.
  let to = corners.findIndex((corner) => (dx ? corner.y === body.y && Math.sign(corner.x - body.x) === dx : dy ? corner.x === body.x && Math.sign(corner.y - body.y) === dy : false));
  let turn = 0;
  if (to < 0) {
    to = corners.findIndex((corner) => corner.x === body.x && corner.y === body.y);
    if (to < 0) return Array(ticks).fill({ x: body.x, y: body.y });
    // Forward the loop goes down its west side.
    const previous = corners[(to + count - 1) % count];
    turn = Math.sign(to >= 0 && previous.x - body.x) === -dx && Math.sign(previous.y - body.y) === -dy ? 1 : -1;
  } else {
    const back = corners[(to + count - 1) % count];
    turn = (dx ? back.y === body.y : back.x === body.x) ? 1 : -1;
  }
  const at = { x: body.x, y: body.y };
  const path = [];
  for (let tick = 0; tick < ticks; tick++) {
    for (let step = 0; step < steps; step++) {
      if (at.x === corners[to].x && at.y === corners[to].y) to = (to + turn + count) % count;
      at.x += Math.sign(corners[to].x - at.x);
      at.y += Math.sign(corners[to].y - at.y);
    }
    path.push({ ...at });
  }
  return path;
}

/** Whether a body on that tile sees the player over the tank: the nearest line between the two misses it. */
function sees(tank, body, size, x, y) {
  const near = (value, start) => Math.min(Math.max(value, start), start + size - 1);
  const [fromX, fromY] = [near(x, body.x), near(y, body.y)];
  const steps = Math.max(Math.abs(x - fromX), Math.abs(y - fromY)) * 2;
  for (let step = 1; step < steps; step++) {
    const atX = Math.round(fromX + ((x - fromX) * step) / steps);
    const atY = Math.round(fromY + ((y - fromY) * step) / steps);
    if (atX >= tank.minX && atX <= tank.maxX && atY >= tank.minY && atY <= tank.maxY) return false;
  }
  return true;
}

function turn(stage) {
  const { room, known, npcs, tick, graphics } = stage;
  const body = npcs.find(({ id }) => id === room.npc);
  keepUp(stage, { protect: "ranged", style: "melee", target: body?.id });
  if (!body) return;
  const asleep = body.animation === room.asleep.animation && tick - body.animationTick < room.asleep.ticks ? body.animationTick : null;
  if (known.last && (known.last.x !== body.x || known.last.y !== body.y)) known.before = known.last;
  known.last = { x: body.x, y: body.y };
  const before = known.before ?? { x: body.x, y: body.y + 1 };
  // Its last step tells its way and its pace.
  const path = asleep === null ? walkOf(room, body, before, 10) : null;
  const waking = asleep === null ? null : asleep + room.asleep.ticks;
  const after = asleep === null ? null : walkOf(room, body, before, 10);
  const hands = new Map(graphics.filter(({ id }) => room.hands.graphics.includes(id)).map((one) => [key(one.x, one.y), landing(one) + room.hands.lands]));
  const seen = new Map();
  const isSeen = (where, x, y) => {
    const id = `${where.x},${where.y}:${key(x, y)}`;
    if (!seen.has(id)) seen.set(id, sees(room.tank, where, body.size, x, y));
    return seen.get(id);
  };
  const cost = (ahead, x, y) => {
    const now = tick + ahead + 1;
    let sum = hands.get(key(x, y)) === now ? HAND_COST : 0;
    if (asleep === null) {
      const where = path[Math.min(path.length - 1, ahead)];
      if (isSeen(where, x, y)) sum += FLIES_COST;
    } else if (now === asleep + room.asleep.stomps || now === asleep + room.asleep.stomps + 1) {
      if (isSeen(body, x, y)) sum += STOMP_COST;
    } else if (now >= waking) {
      if (isSeen(after[Math.min(after.length - 1, now - waking)], x, y)) sum += FLIES_COST;
    }
    return sum;
  };
  const middle = { x: (room.tank.minX + room.tank.maxX) / 2, y: (room.tank.minY + room.tank.maxY) / 2 };
  // Right across the tank from where it is a moment from now.
  const lead = path?.[2] ?? body;
  const opposite = { x: 2 * middle.x - lead.x - (body.size - 1) / 2, y: 2 * middle.y - lead.y - (body.size - 1) / 2 };
  const target = asleep !== null && tick < asleep + room.asleep.stomps - 1 ? body : null;
  act(stage, {
    target, style: "melee", floor: room.floor, cost,
    far: target ? undefined : (x, y) => Math.max(Math.abs(x - opposite.x), Math.abs(y - opposite.y)) / HALF,
  });
}

module.exports = { turn, walkOf, sees, from };
