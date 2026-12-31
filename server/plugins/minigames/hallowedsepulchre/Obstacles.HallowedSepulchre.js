/**
 * The Agility obstacles of each floor, as recorded (rsprox 1862 and 3299, checked against 101743
 * and 104062). Ticks count from the player's last step (A); a handler runs at A+1, so "+n" in the
 * code is A+1+n:
 *
 * - Drops (Jump on the "Stairs" ledges): A+3 the jump-down and its sound, A+4 the landing a plane
 *   lower and jumpdown2, A+5 the animation's end and the XP.
 * - The middle stairs (Climb-down): A+3 the HUD closes and the stairs' fade, A+5 the landing,
 *   facing the way on, A+7 the fade back and the XP, A+9 the HUD again.
 * - Platforms: two hops of two tiles, 2 ticks apart, from A+1; the first stops the timer; the
 *   animation ends a tick after the last. The F4 gate (A+2) and the F2 and F5 stepping stones
 *   (A+2, a hop a tick) do the same with their own moves.
 * - The floor stairs: A+2 the floor's completion and the way down.
 *
 * Handlers see the instance tile; `templateOf` gives the source tile the data is keyed on.
 */
const Common = require("./Common.HallowedSepulchre");
const Run = require("./Run.HallowedSepulchre");

/** ForceMovement's facing: 0 north, 1 east, 2 south, 3 west. */
const FACING = { "0,1": 0, "1,0": 1, "0,-1": 2, "-1,0": 3 };
/** Recorded hop timing, in client cycles. */
const HOP_CYCLES = [12, 27];

function runAt(event) {
  const run = Run.runOf(event.player);
  if (!run?.area || !event.object) return null;
  return { run, tile: run.area.templateOf(event.object.getLocation()) };
}

/** One exact move from template tile `from` to `to`, landing `ticks` later. */
function exactMove(run, from, to, cycles, facing, ticks = 1) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = Common.core;
  const start = run.area.at(from);
  run.player.moveTo(start);
  const movement = new ForceMovement(start.clone(), new Location(to[0] - from[0], to[1] - from[1]), cycles[0], cycles[1], facing, -1);
  const task = new (class extends ForceMovementTask {
    execute() {
      if (run.ended || run.generation !== generation || !present()) return this.stop();
      super.execute();
      run.motion = Common.journey(run.player);
    }
    stop() {
      super.stop();
      run.tasks.delete(this);
    }
  })(run.player, ticks, movement);
  const generation = run.generation, present = Common.journey(run.player, movement);
  run.motion = present;
  run.tasks.add(task);
  TaskManager.submit(task);
}

/** Steps the player can walk from template tile `from` (breadth first, up to `limit` tiles). */
function walkable(run, from, limit = 4000) {
  const { RegionManager } = Common.core;
  const [x0, y0, z] = from;
  const seen = new Set([Common.key(x0, y0, z)]);
  const queue = [[x0, y0]];
  for (let i = 0; i < queue.length && seen.size < limit; i++) {
    const [x, y] = queue[i];
    const at = run.area.at([x, y, z]);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = Common.key(x + dx, y + dy, z);
      if (seen.has(key)) continue;
      if (!RegionManager.canMove(at.getX(), at.getY(), at.getX() + dx, at.getY() + dy, at.getZ(), 1, 1, run.area)) continue;
      seen.add(key);
      queue.push([x + dx, y + dy]);
    }
  }
  return seen;
}

/** Of an obstacle's two ends, the one the player can walk to (the nearer if both or neither). */
function reachableEnd(run, here, ends) {
  const seen = walkable(run, here);
  const reachable = ends.filter((end) => seen.has(Common.key(...end)));
  const pool = reachable.length ? reachable : ends;
  const distance = (end) => Math.abs(end[0] - here[0]) + Math.abs(end[1] - here[1]);
  return pool.reduce((best, end) => (distance(end) < distance(best) ? end : best));
}

function facingOf(dx, dy) {
  return FACING[`${Math.sign(dx)},${Math.sign(dy)}`] ?? 0;
}

function drop(event) {
  const found = runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const to = Common.data.drops[Common.key(...tile)];
  if (!to) return false;
  if (!run.act(5, { agility: true })) return true;
  const { player } = run;
  player.getMovementQueue().reset();
  run.schedule(2, () => {
    Common.animate(player, "jumpDown", 15);
    Common.sound(player, "drop", 15);
  });
  run.schedule(3, () => {
    player.moveTo(run.area.at(to));
    run.motion = Common.journey(player);
    run.lastLanding = to;
    Common.animate(player, "jumpDown2");
  });
  run.schedule(4, () => {
    Common.resetAnimation(player);
    Common.xp(player, "AGILITY", Common.data.xp.drop);
  });
  return true;
}

function stairs(event) {
  const found = runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const to = Common.data.stairs[Common.key(...tile)];
  if (!to) return false;
  if (!run.act(8, { agility: true })) return true;
  const { player } = run;
  player.getMovementQueue().reset();
  run.schedule(2, () => {
    run.closeHud();
    run.fade(true, true);
  });
  run.schedule(4, () => {
    player.moveTo(run.area.at(to));
    run.motion = Common.journey(player);
    run.lastLanding = to;
    Common.face(player, Common.data.stairsFacing[Common.key(...tile)]);
  });
  run.schedule(6, () => {
    run.fade(false);
    Common.xp(player, "AGILITY", Common.data.xp.stairs);
  });
  run.schedule(8, () => {
    run.closeFade();
    if (!run.expired) run.openHud();
  });
  return true;
}

/**
 * Hops through `tiles` (template, the first is where the player starts): the first `first` ticks
 * from now, then one every `spacing`, each with the hop sound. `endAnimation`: the platforms' seq
 * -1 a tick after the last hop (the stepping stones send none).
 */
function hops(run, tiles, { first = 0, spacing, onFirst = () => {}, xp, endAnimation = false }) {
  const { player } = run;
  player.getMovementQueue().reset();
  tiles.slice(1).forEach((to, index) => {
    const from = tiles[index];
    const hop = () => {
      Common.animate(player, "jumpStones");
      Common.sound(player, "hop", 5);
      exactMove(run, from, to, [HOP_CYCLES[0], to[3] ?? HOP_CYCLES[1]], facingOf(to[0] - from[0], to[1] - from[1]));
      if (index === 0) onFirst();
    };
    const at = first + index * spacing;
    if (at === 0) hop();
    else run.schedule(at, hop);
  });
  const last = first + (tiles.length - 2) * spacing;
  if (endAnimation) run.schedule(last + 1, () => Common.resetAnimation(player));
  run.schedule(last + spacing, () => Common.xp(player, "AGILITY", xp));
}

/** A platform's hops: from two tiles before it, onto it, to two tiles past it. */
function platformHops(objectId, [x, y, z]) {
  const [dx, dy] = Common.data.platforms[String(objectId)] ?? [];
  if (dx == null) return null;
  return [[x - 2 * dx, y - 2 * dy, z], [x, y, z], [x + 2 * dx, y + 2 * dy, z]];
}

/** Whether template tile `here` is past the platform `tile`, the way it goes. */
function pastPlatform(objectId, tile, here) {
  const [dx, dy] = Common.data.platforms[String(objectId)];
  return (here[0] - tile[0]) * dx + (here[1] - tile[1]) * dy > 0;
}

function platform(event) {
  const found = runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const path = platformHops(event.objectId, tile);
  if (!path) return false;
  if (!run.act(4)) return true;
  const here = run.area.templateOf(run.player.getLocation());
  if (pastPlatform(event.objectId, tile, here)) {
    run.player.sendMessage(Common.message("noBack"));
    return true;
  }
  run.crossAgilityObstacle(4);
  const xp = run.floorNumber === 5 ? Common.data.xp.platformFloor5 : Common.data.xp.platform;
  hops(run, path, {
    spacing: 2,
    onFirst: () => {
      Common.spam(run.player, Common.message("platform"));
      run.pause();
    },
    xp,
    endAnimation: true,
  });
  return true;
}

function steppingStones(event) {
  const found = runAt(event);
  if (!found) return false;
  const { run } = found;
  const { from, hops: path } = Common.data.steppingStones;
  if (!run.act(5)) return true;
  const here = run.area.templateOf(run.player.getLocation());
  if (here[1] < from[1] - 1) {
    run.player.sendMessage(Common.message("noBack"));
    return true;
  }
  run.crossAgilityObstacle(5);
  const tiles = [from, ...path.map(([x, y, cycles]) => [x, y, from[2], cycles])];
  hops(run, tiles, { first: 1, spacing: 1, onFirst: () => run.pause(), xp: Common.data.xp.steppingStones });
  return true;
}

/**
 * A floor 2 stepping stone's row (recorded, 104062): the stones two tiles apart in line with the
 * one clicked, from the tile before the first to the tile past the last: { ends, stones } or null.
 */
function stoneRow(run, [x, y, z]) {
  const { ids } = Common.data.floor2Stones;
  const isStone = (tile) => run.area.getTemplateObjects(run.area.at(tile)).some((object) => ids.includes(object.getId()));
  for (const [dx, dy] of [[0, 2], [2, 0]]) {
    let low = [x, y, z];
    while (isStone([low[0] - dx, low[1] - dy, z])) low = [low[0] - dx, low[1] - dy, z];
    let high = [x, y, z];
    while (isStone([high[0] + dx, high[1] + dy, z])) high = [high[0] + dx, high[1] + dy, z];
    const stones = (high[0] - low[0] + high[1] - low[1]) / 2 + 1;
    if (stones < 2) continue;
    return { ends: [[low[0] - dx, low[1] - dy, z], [high[0] + dx, high[1] + dy, z]], stones, step: [dx, dy] };
  }
  return null;
}

/** The hops across a stone row from the end the player can walk to. */
function stoneHops(run, row, here) {
  const start = reachableEnd(run, here, row.ends);
  const sign = start === row.ends[0] ? 1 : -1;
  const tiles = [start];
  for (let i = 1; i <= row.stones + 1; i++) {
    tiles.push([start[0] + sign * row.step[0] * i, start[1] + sign * row.step[1] * i, start[2]]);
  }
  return tiles;
}

/** A floor 2 stepping stone: the whole row, a hop a tick from A+2 (recorded, 104062). */
function floor2Stone(event) {
  const found = runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const row = stoneRow(run, tile);
  if (!row) return false;
  const here = run.area.templateOf(run.player.getLocation());
  const tiles = stoneHops(run, row, here);
  if (here[0] !== tiles[0][0] || here[1] !== tiles[0][1]) return false;
  if (!run.act(tiles.length, { agility: true })) return true;
  hops(run, tiles, { first: 1, spacing: 1, xp: Common.data.floor2Stones.xp });
  return true;
}

function gate(event) {
  const found = runAt(event);
  if (!found) return false;
  const { run } = found;
  const { from, to, cycles } = Common.data.gate;
  if (!run.act(4)) return true;
  const here = run.area.templateOf(run.player.getLocation());
  if (here[1] > from[1]) {
    run.player.sendMessage(Common.message("noBack"));
    return true;
  }
  run.crossAgilityObstacle(4);
  run.player.getMovementQueue().reset();
  // Recorded: the squeeze at A+2, the animation's end at A+4.
  run.schedule(1, () => {
    Common.spam(run.player, Common.message("gate"));
    Common.animate(run.player, "squeeze");
    exactMove(run, from, to, cycles, facingOf(to[0] - from[0], to[1] - from[1]), 2);
    run.pause();
  });
  run.schedule(3, () => {
    Common.resetAnimation(run.player);
    Common.xp(run.player, "AGILITY", Common.data.xp.gate);
  });
  return true;
}

/** The floor stairs: the next floor's Agility level, then A+2 the floor's credit and the way down. */
function floorStairs(event) {
  const found = runAt(event);
  if (!found) return false;
  const { run } = found;
  const { player } = run;
  if (run.transitioning || require("./Traps.HallowedSepulchre").holding(run)) return true;
  if (run.expired) {
    player.sendMessage(Common.message("stairsBlocked"));
    return true;
  }
  const next = Common.data.floors.find((floor) => floor.floor === run.floorNumber + 1);
  if (!next) return false;
  if (Common.agilityRequired() && Common.level(player, "AGILITY") < next.agility) {
    player.sendMessage(Common.message("agilityLevel", { level: next.agility }));
    return true;
  }
  player.getMovementQueue().reset();
  run.transitioning = true;
  run.travel = Common.journey(player);
  run.schedule(1, () => run.completeFloor());
  return true;
}

/** Template tiles obstacles are used from, by object id: (run, tile, here, id) => tile or null. */
const startTiles = new Map();

function registerStart(ids, start) {
  for (const id of [].concat(ids)) startTiles.set(id, start);
}

/**
 * Walk to the obstacle's own start tile: the platforms and stones sit across gaps the player
 * can't stand next to, and the pillars, bridges and portals are used from a set tile.
 */
function route(event) {
  const start = startTiles.get(event.objectId);
  const run = start && Run.runOf(event.player);
  if (!run?.area || !event.object) return;
  const tile = run.area.templateOf(event.object.getLocation());
  const here = run.area.templateOf(event.player.getLocation());
  const to = start(run, tile, here, event.objectId);
  if (!to) return;
  // No walk: the engine runs the handler on the click's own tick, a tick before the usual A+1.
  run.clickedInPlace = to[0] === here[0] && to[1] === here[1] && to[2] === here[2] ? run.ticks : null;
  const at = run.area.at(to);
  event.destination = { x: at.getX(), y: at.getY(), z: at.getZ() };
}

function attachObstacles(api) {
  const { data } = Common;
  registerStart(Object.keys(data.platforms).map(Number), (run, tile, here, id) => (
    pastPlatform(id, tile, here) ? null : platformHops(id, tile)[0]));
  registerStart(data.steppingStones.ids, () => data.steppingStones.from);
  registerStart(data.gate.id, () => data.gate.from);
  registerStart(data.floor2Stones.ids, (run, tile, here) => {
    const row = stoneRow(run, tile);
    return row ? stoneHops(run, row, here)[0] : null;
  });
  api.onObjectRoute(route);
  api.onObjectClick(data.dropIds, 1, drop);
  api.onObjectClick(data.stairIds, 1, stairs);
  api.onObjectClick(Object.keys(data.platforms).map(Number), 1, platform);
  api.onObjectClick(data.steppingStones.ids, 1, steppingStones);
  api.onObjectClick(data.gate.id, 1, gate);
  api.onObjectClick(data.floor2Stones.ids, 1, floor2Stone);
  api.onObjectClick(data.floorStairs, 1, floorStairs);
}

module.exports = { attachObstacles, exactMove, facingOf, runAt, registerStart, reachableEnd };
