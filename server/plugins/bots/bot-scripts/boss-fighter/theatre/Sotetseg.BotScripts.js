"use strict";

// Sotetseg: the whole team on one tile, out of reach of its horns, so that the great ball is everyone's to share; each prays against the
// ball that is on its way to it. Whoever it sends to the shadow realm follows the red path to the portal; the others see each tile they
// step on light up, wait beside the maze until they know the way, and then run it together.

const { act, from, keepUp, CYCLES_PER_TICK } = require("../raid/Stage.BotScripts");

/** So many dark tiles may lie there without a maze. */
const FLOOR_SIGHT = 1;
/** Without a light for so long there is no more of the path to come: the rest of the way is a guess. */
const LOST_TICKS = 25;

/** A maze's path between two tiles of it that somebody ran from the one to the other: up its columns, along the rows between them. */
function between(from, to, minY) {
  const tiles = [];
  let { x, y } = from;
  while (x !== to.x || y !== to.y) {
    if (x !== to.x && ((y - minY) % 2 === 1 || y === to.y)) x += Math.sign(to.x - x);
    else y += Math.sign(to.y - y);
    tiles.push({ x, y });
  }
  return tiles;
}

/** The path so far with the tile that lights up now, and those the runner took to it. */
function longer(path, tile, minY) {
  const last = path.at(-1) ?? { x: tile.x, y: minY - 1 };
  if (tile.y < last.y || path.some(({ x, y }) => x === tile.x && y === tile.y)) return path;
  return [...path, ...between(last, { x: tile.x, y: tile.y }, minY)];
}

/** All of a path that lies there in red, from its first row on. */
function inOrder(tiles, minY) {
  const left = [...tiles];
  const path = [];
  let next = left.findIndex(({ y }) => y === minY);
  while (next >= 0) {
    const [{ x, y }] = left.splice(next, 1);
    path.push({ x, y });
    next = left.findIndex((tile) => Math.abs(tile.x - x) + Math.abs(tile.y - y) === 1);
  }
  return path;
}

/** Where to run to from `at`: before the path's first tile, along it as far as it is straight, and off its end. A corner a step away is cut, which still ends on it. */
function stride(path, at, { minY, maxY }) {
  const first = path[0] ?? at;
  const way = [{ x: first.x, y: minY - 1 }, ...path];
  while (way.at(-1).y < maxY + 2) way.push({ x: way.at(-1).x, y: way.at(-1).y + 1 });
  const from = way.findIndex(({ x, y }) => x === at.x && y === at.y);
  if (from < 0) return at.y < minY ? way[0] : way.reduce((a, b) => (Math.hypot(b.x - at.x, b.y - at.y) < Math.hypot(a.x - at.x, a.y - at.y) ? b : a));
  const corner = way[from + 2];
  if (corner && Math.abs(corner.x - at.x) === 1 && Math.abs(corner.y - at.y) === 1) return corner;
  let to = from;
  while (way[to + 1] && (way[to + 1].x === at.x || way[to + 1].y === at.y)) to++;
  return way[to];
}

/** The style of the ball that gets to the player first, of those a prayer clicked now is in time for. */
function incoming({ balls }, { projectiles, me, tick }) {
  const lands = ({ speed, tick: thrown }) => thrown + Math.ceil(speed / CYCLES_PER_TICK);
  const mine = projectiles.filter((ball) => balls[ball.id] && ball.target?.player && ball.target.index === me.index && lands(ball) > tick).sort((a, b) => lands(a) - lands(b));
  return mine.length ? balls[mine[0].id] : "magic";
}

/** In the shadow realm: along the path, for the others to see, and home by the portal. */
function run(stage) {
  const { room: { realm, maze, red, dark, portal }, known, me, write, locs, fight, visit, tick } = stage;
  const [dx, dy] = [maze.minX - realm.minX, maze.minY - realm.minY];
  const lit = locs.filter(({ id }) => id === red);
  if (lit.length) known.path = inOrder(lit.map(({ x, y }) => ({ x: x + dx, y: y + dy })), maze.minY);
  const way = locs.find(({ id }) => id === portal);
  // Over without them, the floor is light and there is nothing left to show.
  const shows = known.path?.length && me.y <= realm.maxY && locs.some(({ id }) => id === dark);
  if (shows) {
    const { x, y } = stride(known.path, { x: me.x + dx, y: me.y + dy }, maze);
    write.walk(x - dx, y - dy, true);
  } else if (way && fight.clickDue(visit, "portal", tick)) write.interactLoc(way.x, way.y, way.id, "Enter");
  else if (!way && fight.clickDue(visit, "stride", tick)) write.walk(me.x, Math.min(realm.maxY, me.y + 10), true);
}

/** Beside the maze: over it once its path is known, all of them at once, as what comes after the first of them catches whoever starts later. */
function cross({ room: { maze, red, tornado }, known, me, players, npcs, write, locs, tick }) {
  const lit = locs.find(({ id, x, y }) => id === red && x >= maze.minX && x <= maze.maxX && y >= maze.minY && y <= maze.maxY);
  if (lit) known.path = longer(known.path ?? [], lit, maze.minY);
  if (lit || !known.lit) known.lit = tick;
  if (me.y > maze.maxY) return;
  const path = known.path ?? [];
  const next = stride(path, me, maze);
  if (me.y < maze.minY && next.y >= maze.minY) {
    const lost = tick - known.lit > LOST_TICKS;
    // A runner may step from the row before the last right over it.
    const whole = path.at(-1)?.y === maze.maxY || (!lit && path.at(-1)?.y === maze.maxY - 1);
    if (!whole && !lost) return;
    if (npcs.some(({ id }) => id === tornado)) return;
    if (!lost && players.some(({ x, y }) => y < maze.minY && (x !== me.x || y !== me.y))) return;
  }
  write.walk(next.x, next.y, true);
}

function turn(stage) {
  const { room, known, npcs, me, locs } = stage;
  if (me.z === room.realm.z) {
    keepUp(stage, { protect: null });
    run(stage);
    return;
  }
  const sotetseg = npcs.find(({ id }) => id === room.fighting);
  keepUp(stage, { protect: incoming(room, stage), style: "ranged", target: sotetseg?.id });
  const [x, y] = room.stack;
  if (locs.filter(({ id }) => id === room.dark).length > FLOOR_SIGHT) {
    cross(stage);
    return;
  }
  // A maze is on its way from his cry to its tiles, and moves everybody first.
  if (npcs.some(({ id }) => id === room.waiting)) return;
  Object.assign(known, { path: null, lit: null });
  act(stage, { target: sotetseg ?? null, style: "ranged", floor: room.floor, far: (tx, ty) => from({ x: tx, y: ty }, { x, y, size: 1 }) });
}

module.exports = { turn, incoming, between, inOrder, longer, stride };
