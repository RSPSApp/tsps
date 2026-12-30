"use strict";

/**
 * What a player knows of the Hallowed Sepulchre once they have run it a few times: the way through each floor, and what every trap does
 * on which tick from the floor's start. For sdk.data.server.bossFight("Hallowed Sepulchre"). Worked out from the same floors and traps the
 * run plays (Run, Traps), on the map's own tiles.
 */

const Common = require("./Common.HallowedSepulchre");
const Traps = require("./Traps.HallowedSepulchre");

const STEPS = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];
const key = (tile) => tile.join(",");

/** Everything one can walk to from a tile without an obstacle. */
function reach(core, area, from) {
  const seen = new Map([[key(from), from]]);
  for (const at of seen.values()) {
    for (const [dx, dy] of STEPS) {
      const next = [at[0] + dx, at[1] + dy, at[2]];
      if (seen.has(key(next))) continue;
      const here = area.at(at);
      if (core.RegionManager.canMove(here.getX(), here.getY(), here.getX() + dx, here.getY() + dy, here.getZ(), 1, 1, area)) seen.set(key(next), next);
    }
  }
  return seen;
}

/** Every object of the floor with one of these ids, by its map tile. */
function objectsOf(area, ids) {
  const found = [];
  for (let plane = 0; plane < 4; plane++) {
    for (let cx = 0; cx < 12; cx++) {
      for (let cy = 0; cy < 12; cy++) {
        for (const object of area.getChunkObjects(plane, cx, cy)) if (ids.includes(object.getId())) found.push({ object, id: object.getId(), at: area.templateOf(object.getLocation()) });
      }
    }
  }
  return found;
}

/** The ways on from one part of a floor to the next: where each is clicked, stood at, and where it leads. */
function waysOn(data, area) {
  const ways = [];
  const add = (id, at, from, to, ends = false) => ways.push({ id, at, from, to, ends });
  for (const { id, at } of objectsOf(area, [...data.dropIds, ...data.stairIds])) {
    const to = data.drops[key(at)] ?? data.stairs[key(at)];
    if (to) add(id, at, null, to);
  }
  for (const [id, [dx, dy]] of Object.entries(data.platforms)) {
    for (const { at: [x, y, z] } of objectsOf(area, [Number(id)])) add(Number(id), [x, y, z], [x - 2 * dx, y - 2 * dy, z], [x + 2 * dx, y + 2 * dy, z], true);
  }
  const stones = objectsOf(area, data.floor2Stones.ids);
  const isStone = (tile) => stones.some(({ at }) => key(at) === key(tile));
  for (const { id, at: [x, y, z] } of stones) {
    for (const [dx, dy] of [[0, 2], [0, -2], [2, 0], [-2, 0]]) {
      if (isStone([x - dx, y - dy, z]) || !isStone([x + dx, y + dy, z])) continue;
      let last = [x, y, z];
      while (isStone([last[0] + dx, last[1] + dy, z])) last = [last[0] + dx, last[1] + dy, z];
      add(id, [x, y, z], [x - dx, y - dy, z], [last[0] + dx, last[1] + dy, z]);
    }
  }
  const { gate, steppingStones } = data;
  for (const { id, at } of objectsOf(area, [gate.id])) add(id, at, gate.from, gate.to, true);
  const first = objectsOf(area, steppingStones.ids)[0];
  if (first) add(first.id, first.at, steppingStones.from, [...steppingStones.hops.at(-1).slice(0, 2), steppingStones.from[2]], true);
  return ways;
}

/** Whether a player standing on one of these tiles is beside something. */
const beside = (tiles, [x, y, z], size) => [...tiles.values()].filter((tile) => tile[2] === z && tile[0] >= x - 1 && tile[0] <= x + size[0] && tile[1] >= y - 1 && tile[1] <= y + size[1]);

/** The shortest chain of ways from a floor's start to where it ends, each with the tiles it can be used from. */
function routeFrom(core, area, ways, start, goals) {
  const open = [{ at: start, legs: [] }];
  const been = new Set();
  for (const { at, legs } of open) {
    const tiles = reach(core, area, at);
    const goal = goals.map((one) => ({ ...one, from: beside(tiles, one.at, one.size) })).find(({ from }) => from.length);
    if (goal) return [...legs, { id: goal.id, at: goal.at, from: goal.from, to: null }];
    for (const way of ways) {
      const from = way.from ? (tiles.has(key(way.from)) ? [way.from] : []) : beside(tiles, way.at, way.size ?? [1, 1]);
      if (!from.length || been.has(key(way.to))) continue;
      been.add(key(way.to));
      open.push({ at: way.to, legs: [...legs, { id: way.id, at: way.at, from, to: way.to, ...(way.ends && { ends: true }) }] });
    }
  }
  return null;
}

const sizeOf = (object) => {
  const definition = object.getDefinition();
  const turned = (object.getFace() & 1) === 1;
  return turned ? [definition.getSizeY(), definition.getSizeX()] : [definition.getSizeX(), definition.getSizeY()];
};

function floorFacts(core, floor) {
  const { data } = Common;
  const area = new (require("./Run.HallowedSepulchre").floorArea())({}, floor);
  const run = { floorNumber: floor.floor, area };
  // Open for as long as the timer runs, as the run has them.
  for (const barrier of floor.floor === data.floors.length ? objectsOf(area, [data.finalBarriers.id]) : []) core.RegionManager.removeObjectClipping(barrier.object);
  Traps.build(run);
  const { fires, crossbows, swords, lightning, pads } = run.traps;
  const ways = waysOn(data, area);
  for (const way of ways) way.size = sizeOf(objectsOf(area, [way.id]).find(({ at }) => key(at) === key(way.at)).object);
  const goals = objectsOf(area, floor.floor === data.floors.length ? [data.finalChest] : data.floorStairs).map(({ object, id, at }) => ({ id, at, size: sizeOf(object) }));
  const { crossbow } = data.traps;
  const facts = {
    level: floor.agility,
    source: floor.source,
    starts: floor.variants.map(({ start }) => ({ at: start, route: routeFrom(core, area, ways, start, goals) })),
    fires: fires.map(({ tiles, period, readies }) => ({ tiles, period, readies })),
    bolts: crossbows.map(({ lanes, distance, tier, period, ready }) => ({
      lanes: lanes.map(({ tile, face }) => ({ at: tile, way: Traps.FACING[face] })), fired: crossbow.lanesFired[tier], first: crossbow.spawn[tier], step: crossbow.step[tier], distance, period, ready,
    })),
    swords: swords.map(({ tile, face, path, period, ready }) => ({ at: tile, way: Traps.FACING[face], path, period, ready })),
    lightning: lightning.map(({ tiles, period, start }) => ({ tiles, period, start })),
    pads: pads.map(({ tile, forward }) => ({ at: tile, forward })),
  };
  area.destroy();
  return facts;
}

const bossFight = (core) => {
  const { data } = Common;
  const varbit = (name) => data.varbits[name];
  return {
    npc: "Hallowed Sepulchre",
    door: { id: data.lobby.stairs, stand: data.lobby.exitTile },
    mausoleum: { object: data.mausoleum.door, option: "Enter", at: data.mausoleum.darkmeyerTile },
    host: { npc: data.lobby.npc, option: "Talk-to" },
    says: { begins: /You venture (?:further )?down/.source, completed: data.messages.completed },
    answers: [data.messages.entryYes],
    timer: varbit("hallowed_time_remaining"),
    met: varbit("hallowed_tutorial"),
    stopped: varbit("hallowed_block_climbover"),
    looted: varbit("hallowed_final_chest_looted"),
    obelisk: data.obelisk,
    // On which ticks of its turn a fire burns, a lightning patch strikes, and how long after its turn begins a bolt or a sword is off.
    boltNpcs: Object.values(data.traps.crossbow.npcs),
    burns: [data.traps.fire.hitStart, data.traps.fire.hitEnd],
    strikes: 2,
    leaves: 2,
    floors: data.floors.map((floor) => floorFacts(core, floor)),
  };
};

module.exports = { bossFight };
