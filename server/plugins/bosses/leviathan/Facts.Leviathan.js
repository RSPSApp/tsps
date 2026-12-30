"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/leviathan.json");
const Model = require("./Model.Leviathan");
const { DESTINATIONS } = require("../../items/RingOfShadows.plugin");

const { arena, cache: names, lightning, normal, normalLightning, normalSmoke, normalStun, pathfinder, roar, site } = data;
const TELEPORT = DESTINATIONS.find(({ label }) => label === "The Scar");
/** The island the player rows to, from its boat to the far side of the water round the arena. */
const lair = { minX: site.islandBoat[0] - 5, maxX: arena.east + 4, minY: arena.south - 6, maxY: arena.north + 7, z: 0 };
/** Its orbs fly this short once they come one a tick: time to stun it. A stun alone leaves the volley tier alone; a wound resets it. */
const FAST_FLIGHT = 3;
/** Under this share of its hitpoints nothing stuns it any more. */
const ENRAGED = 0.2;
const [cornerX, cornerY] = [0, 1].map((axis) => arena.pathCorners.map((corner) => corner[axis]));
const ADJACENT = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];
const keyOf = ([x, y]) => `${x},${y}`;

/** Its lightning beam points along one of so many directions, evenly spaced from half a step clockwise of north (Model.turnBeam). */
const BEAM_STEP = 360 / lightning.ring.length;
/** How far to either side of its direction the beam burns, in degrees, outside the pool. */
const beamWidth = () => Math.ceil(Math.max(...lightning.ring.flatMap((to, index) => lightning.cones[to.join(",")]
  .map(([x, y]) => [x - arena.centre[0], y - arena.centre[1]]).filter(([dx, dy]) => Math.max(Math.abs(dx), Math.abs(dy)) >= 5)
  .map(([dx, dy]) => Math.abs((Math.atan2(dx, dy) * 180 / Math.PI - BEAM_STEP * (index + 0.5) + 900) % 360 - 180)))));

/** The pool-adjacent bite tiles as static map geometry: the reachable arena floor within six of the pool and beside its unwalkable interior.
 *  A square around the boss is not this region (its four inner corners are walkable but do not bite). Export time only: a temporary
 *  cache-template area supplies the same collision a client receives; no live encounter or dynamic rubble is read. */
function biteTiles({ RegionManager, Location, TemplatedInstanceArea }) {
  const { width, height, planes, sourceChunkX, sourceChunkY } = data.instance;
  const area = new TemplatedInstanceArea(width, height);
  try {
    for (const z of planes) for (let x = 0; x < width; x++) for (let y = 0; y < height; y++)
      area.setChunk(z, x, y, { sourceChunkX: sourceChunkX + x, sourceChunkY: sourceChunkY + y, sourcePlane: z, rotation: 0 });
    const at = ([x, y]) => new Location(x - sourceChunkX * 8 + area.getBaseX(), y - sourceChunkY * 8 + area.getBaseY(), 0);
    const { west, east, south, north } = arena, start = site.arenaArrival.slice(0, 2);
    const floor = new Set([keyOf(start)]), todo = [start];
    for (const from of todo) for (const [dx, dy] of ADJACENT) {
      const to = [from[0] + dx, from[1] + dy], key = keyOf(to);
      if (floor.has(key) || to[0] < west || to[0] > east || to[1] < south || to[1] > north) continue;
      if (!RegionManager.canMovestart(at(from), at(to), 1, 1, area)) continue;
      floor.add(key);
      todo.push(to);
    }
    return [...floor].map((key) => key.split(",").map(Number)).filter(([x, y]) =>
      Math.max(Math.abs(x - arena.centre[0]), Math.abs(y - arena.centre[1])) <= 6
      && ADJACENT.some(([dx, dy]) => !floor.has(keyOf([x + dx, y + dy]))))
      .sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([x, y]) => ({ x, y }));
  } finally {
    area.destroy();
  }
}

function bossFight(core) {
  const { CacheDefinitions: cache } = core;
  const npc = (key) => cache.getNpcId(names.npcs[key]);
  const loc = (key) => cache.getLocId(names.locs[key]);
  const seq = (key) => cache.getSeqId(names.seqs[key]);
  const gfx = (key) => cache.getSpotanimId(names.gfx[key]);
  const rock = { landsAfter: roar.flightTicks, delayed: roar.graphicDelayCycles };
  return {
    npc: npc("boss"),
    restingStyle: "magic",
    bank: Banks.EDGEVILLE,
    bySpell: true,
    lair,
    floor: { minX: arena.west, maxX: arena.east, minY: arena.south, maxY: arena.north, z: 0 },
    centre: arena.loot,
    biteTiles: biteTiles(core),
    // How long an orb flies gets shorter with every volley: as long as the client draws it.
    projectiles: {
      ...Object.fromEntries(["magic", "ranged", "melee"].map((style) => [gfx(style), { style }])),
      [gfx("debris")]: { area: 0 },
      [gfx("smokeBoulder")]: { area: 0 },
    },
    fallingGraphics: Object.fromEntries(["roarRubble0", "roarRubble1", "roarRubble2", "roarRubble3", "fallingBreak0", "fallingBreak1"].map((key) => [gfx(key), rock])),
    animations: {
      // The SDK timestamps the packet, not its delayed visual start: 10285 is sent at +3 with delay 30 and the loop
      // replaces it at +7. Keep the initial cue until the end animation at +42 (the last pulse is +41).
      [seq("lightning")]: { keepMoving: normalLightning.endTicks - normalLightning.startTicks, landsAfter: normalLightning.loopStartTicks - normalLightning.startTicks, pauses: true },
      // Throws start one tick after this animation and continue through its tenth tick. The charge animation at +13
      // then gives three ticks to get behind any rubble already visible before the blast at +16.
      [seq("smoke")]: { keepMoving: normalSmoke.chargeTicks - normalSmoke.startTicks, landsAfter: normalSmoke.firstThrowTicks - normalSmoke.startTicks, pauses: true },
    },
    // It turns the beam a step a tick after the player, and does not bite meanwhile: run round it along the pool, ahead of the beam.
    beam: {
      windUp: seq("lightning"), animations: [seq("lightningLoop")], graphic: gfx("lightningGround"), centre: { x: arena.centre[0], y: arena.centre[1] },
      first: BEAM_STEP / 2, step: BEAM_STEP, wide: beamWidth(),
      startsAfter: normalLightning.loopStartTicks - normalLightning.startTicks, endsAfter: normalLightning.endTicks - normalLightning.startTicks,
    },
    // Any standing rubble on the line of sight from its middle (Model.sight) shelters, including rubble from an earlier roar or smoke.
    cover: {
      from: { x: arena.centre[0], y: arena.centre[1] }, objects: [loc("debris")], sight: true,
      // The last of the rocks it throws at the player comes down before the blast: behind that one.
      rocks: { projectile: gfx("smokeBoulder"), count: normalSmoke.throws, apart: normalSmoke.throws, blastAfter: normalSmoke.blastTicks - (normalSmoke.firstThrowTicks + normalSmoke.throws - 1) },
      animations: { [seq("smokeBlast")]: { landsAfter: normalSmoke.blastTicks - normalSmoke.chargeTicks } },
    },
    // Behind it (Model.behind): this many of its eight sectors (Model.sector) round from where the spell was cast.
    stun: {
      spells: ["Shadow Barrage", "Shadow Blitz", "Shadow Burst", "Shadow Rush"], says: "Your spell stuns the Leviathan!", flies: FAST_FLIGHT, above: ENRAGED,
      lasts: normalStun.resetTicks - normalStun.messageTicks + normal.stunTicks, castBefore: normalStun.messageTicks, sector: Model.SECTOR, apart: Model.REAR_SECTORS,
    },
    // Once it is enraged its orbs pierce a prayer, but not by the one that walks round it.
    aura: { npc: npc("pathfinder"), reach: normal.auraRadius, spawnDelay: pathfinder.spawnDelayTicks, spawnAnimation: seq("pathfinderSpawn"), round: { minX: Math.min(...cornerX), maxX: Math.max(...cornerX), minY: Math.min(...cornerY), maxY: Math.max(...cornerY) } },
    arena: { minX: arena.west, maxX: arena.east, minY: arena.south, maxY: arena.north, z: 0, first: true, way: { object: loc("entry"), option: "Climb", tile: site.handholds } },
    entrance: { object: "Rowboat", options: { private: "Travel" }, tile: site.campReturn },
    // Its boat takes a player from the arena only once they have killed it.
    exit: { object: loc("boatLeave"), option: "Travel" },
    // With an orb in the bag the way to the fight asks whether to use it up for the awakened form.
    declines: "awakener's orb",
    teleport: { item: "Ring of shadows", option: "Teleport", pick: TELEPORT.label, tile: TELEPORT.tile },
  };
}

module.exports = { bossFight };
