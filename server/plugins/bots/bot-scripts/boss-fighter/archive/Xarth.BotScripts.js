"use strict";

// Xarth: shot from where neither of the heaps that may fall next stands between, behind the last one for the wave that goes all round; and
// once the floor burns, his corpses before they reach him.

const { act, from, gap, key, keepUp, landing, pace, rank, weakening } = require("../raid/Stage.BotScripts");
const { sheltered } = require("../theatre/Verzik.BotScripts");

const WAVE_COST = 40;
const FIRE_COST = 15;
const SHOWER_COST = 20;
const SLASH_COST = 12;
/** How strongly the lee of the last heap draws a player who has to be there soon. */
const DRAW = 1.5;
const LEE_TILES = 2;

/** How strongly a player is drawn back to its post in the second half, and how far off it is still there. */
const POST_COST = 1.5;
const POST_TILES = 1;
/** So many of its own shots at a corpse and it is most likely done for, once they have had time to tell. */
const SHOTS = 3;
const TELL_TICKS = 3;

/** Half of the team before one corner of him, half before the one across: between them they reach every edge the corpses come from. */
function post({ me, players }, him) {
  return rank({ me, players }) % 2 ? { x: him.x + him.size + 1, y: him.y - 2 } : { x: him.x - 2, y: him.y + him.size + 1 };
}

/**
 * The corpse to shoot at: of those in its sight the first to get to him, save one it has shot at enough. What it takes from one he gets back twice less, so they all come before him; next to him they are his already.
 */
function corpseFor({ read, queries, known, me, tick }, him, corpses, open) {
  const waits = queries.attackDelay(read.self());
  known.shots ??= new Map();
  if (waits > (known.waited ?? 0)) {
    const { count = 0, at = -Infinity } = known.shots.get(me.targetIndex) ?? {};
    known.shots.set(me.targetIndex, { count: tick - at > TELL_TICKS ? 1 : count + 1, at: tick });
  }
  known.waited = waits;
  const done = ({ index }) => {
    const shot = known.shots.get(index);
    return !!shot && shot.count >= SHOTS && tick - shot.at <= TELL_TICKS;
  };
  const left = corpses.filter((corpse) => from(corpse, him) > 1 && !done(corpse)).sort((a, b) => from(a, him) - from(b, him) || a.index - b.index);
  return left.find((corpse) => open(corpse, me.x, me.y));
}

/** Whether a tile lies in the quarter of the floor from his body out to a heap. */
function inWedge(him, size, heap, width, { x, y }) {
  const middle = him.x + size / 2;
  const height = him.y + size / 2;
  const dx = heap.x + width / 2 - middle;
  const dy = heap.y + width / 2 - height;
  const across = Math.abs(dx) >= Math.abs(dy);
  const out = across ? (dx > 0 ? x - (him.x + size - 1) : him.x - x) : dy > 0 ? y - (him.y + size - 1) : him.y - y;
  const [side, start] = across ? [y, him.y] : [x, him.x];
  return out >= 1 && side >= start - out && side <= start + size - 1 + out;
}

function turn(stage) {
  const { room, known, npcs, locs, graphics, tick } = stage;
  const { heaps, blast } = room;
  const him = npcs.find(({ id }) => id === room.npc);
  const standing = heaps.tiles.filter((tile) => npcs.some(({ id, x, y }) => id === heaps.npc && x === tile.x && y === tile.y));
  known.fell ||= standing.length === 0 && !!him;
  keepUp(stage, { protect: known.fell ? "ranged" : "magic", style: "ranged", target: him?.id });
  if (!him) return;
  const wave = him.animation === blast.animation ? him.animationTick + blast.lands : null;
  const last = standing.length === 1;
  // Which of the first two falls first nothing tells; the one in between is always the second.
  const next = standing.length === heaps.tiles.length ? standing.filter((tile) => tile !== heaps.tiles[heaps.second]) : [heaps.tiles[heaps.second]];
  const lee = new Map();
  const covered = (x, y) => {
    const id = key(x, y);
    if (!lee.has(id)) lee.set(id, sheltered(heaps, standing, him, x, y));
    return lee.get(id);
  };
  const struck = (x, y) => (last ? !covered(x, y) : next.some((heap) => inWedge(him, him.size, heap, heaps.size, { x, y })));
  const fires = new Set(locs.filter(({ id }) => id === room.fire).map(({ x, y }) => key(x, y)));
  const falling = new Map(graphics.filter(({ id }) => id === room.shower).map((one) => [key(one.x, one.y), landing(one)]));
  const corpses = npcs.filter(({ id, hitpoints }) => id === room.corpse && hitpoints > 0);
  let shelters = [];
  if (last) for (let x = room.floor.minX; x <= room.floor.maxX; x++) for (let y = room.floor.minY; y <= room.floor.maxY; y++) if (covered(x, y)) shelters.push({ x, y });
  shelters = shelters.sort((a, b) => from(a, him) - from(b, him)).slice(0, 6);
  const open = (body, x, y) => from({ x, y }, body) <= stage.reach && !sheltered(him, [him], body, x, y);
  // Fire keeps blows off him until the last heap is down.
  const weakens = known.fell && weakening(stage, him, room.weakens);
  const target = weakens ? him : corpseFor(stage, him, corpses, open) ?? him;
  const stand = post(stage, him);
  act(stage, {
    ...pace(stage),
    // He is in the way of a shot at what comes from behind him.
    hits: (x, y) => target === him || open(target, x, y),
    target, style: weakens ? "melee" : "ranged", fast: !weakens, special: weakens ? room.weakens.weapon : null, floor: room.floor,
    cost: (ahead, x, y) => {
      const now = tick + ahead + 1;
      let sum = fires.has(key(x, y)) ? FIRE_COST : 0;
      if (!weakens && from({ x, y }, him) <= 1) sum += SLASH_COST;
      if (falling.get(key(x, y)) === now) sum += SHOWER_COST;
      if (!known.fell && wave !== null && now >= wave && now <= wave + 1 && struck(x, y)) sum += WAVE_COST;
      // Where it will strike is where not to be found standing.
      else if (!known.fell && !last && struck(x, y)) sum += 1;
      if (known.fell && !weakens) sum += Math.max(0, gap(stand, { x, y }) - POST_TILES) * POST_COST;
      if (shelters.length) sum += Math.max(0, Math.min(...shelters.map((spot) => gap(spot, { x, y }))) - LEE_TILES) * DRAW;
      return sum;
    },
  });
}

module.exports = { turn, inWedge };
