"use strict";

/**
 * What each wave sends in, and where.
 *
 * The composition is the LlemonDuck "fortis-colosseum" RuneLite plugin's (BSD-2-Clause), as
 * Offline_Scape ports it; the 13 fixed spawn points are Supalosa's colosseum line-of-sight tool's.
 * Both match the Wiki's wave breakdown, and the capture's wave 1 (the trio around 1826, 3111 and
 * a shaman on point 1) fits them.
 */

const Shared = require("./Shared.Colosseum");

/** South-west corners, in the arena's world tiles. */
const SPAWN_POINTS = [
  { x: 1811, y: 3104 }, { x: 1817, y: 3106 }, { x: 1811, y: 3109 }, { x: 1821, y: 3109 },
  { x: 1827, y: 3109 }, { x: 1825, y: 3114 }, { x: 1821, y: 3103 }, { x: 1827, y: 3103 },
  { x: 1824, y: 3099 }, { x: 1832, y: 3107 }, { x: 1836, y: 3109 }, { x: 1836, y: 3104 },
  /** Wave 11's second Shockwave Colossus stands here (capture); the table above had twelve. */
  { x: 1825, y: 3111 },
];
/** No spawn point within this many tiles of the player is used (Offline_Scape, from captures). */
const SPAWN_EXCLUSION = 4;
/** The Fremennik trio forms around a random tile in the middle (Offline_Scape, from captures). */
const FREMENNIK_ZONE = { minX: 1821, maxX: 1827, minY: 3105, maxY: 3111 };
/**
 * Where each of the trio stands, from the player and from the middle of their formation:
 * berserker north, seer east, archer west, Quartet's extra warbander south (Wiki; Offline_Scape's
 * captures).
 */
const TRIO_OFFSETS = { berserker: [0, 1], seer: [1, 0], archer: [-1, 0], quartet: [0, -1] };
/** The four formation slots, in the order they are filled. */
const TRIO_KINDS = ["berserker", "archer", "seer", "quartet"];
/**
 * Reinforcements arrive 40 seconds into a wave (66 ticks after its start: 14 of 14 captured), through
 * the gate nearer the player: the north one from y 3106 (the middle, equally near both) up. Each
 * lands on one of the three tiles inside its gate, x 1823-1825, y 3120 north or 3092 south
 * (rsprox.net 1150, 1156, 1234, 1235, 1239, 1245, 1247, 4119, 4127, 4129, 4131, 4143: 61 Jaguars,
 * Serpent shamans and Minotaurs, every one; the normal-world captures agree, 73 at the north gate
 * and 9 at the south). The tiles were y 3122 / 3091 and x up to 1826, which drew the 3x3 Minotaur
 * into the gateway's walls (the collision there is open, so it could still walk out).
 */
const REINFORCEMENT_TICKS = 66;
const GATES = { north: 3120, south: 3092 };
const GATE_MIN_X = 1823;
const GATE_TILES = 3;
const GATE_NORTH_FROM_Y = 3106;

function ids() {
  const N = Shared.core().NpcIdentifiers;
  return {
    berserker: N.FREMENNIK_WARBAND_BERSERKER,
    archer: N.FREMENNIK_WARBAND_ARCHER,
    seer: N.FREMENNIK_WARBAND_SEER,
    shaman: N.SERPENT_SHAMAN,
    jaguar: N.JAGUAR_WARRIOR,
    javelin: N.JAVELIN_COLOSSUS,
    manticore: N.MANTICORE,
    shockwave: N.SHOCKWAVE_COLOSSUS,
    minotaur: N.MINOTAUR_4,
    minotaurRouting: N.MINOTAUR_5,
    sol: N.SOL_HEREDIT,
  };
}

/**
 * The NPCs a wave starts with. `active` is the run's modifiers (by key). Quartet adds a
 * random warbander (Wiki).
 */
function startingNpcs(wave, active, random = Math.random) {
  const I = ids();
  const npcs = [I.berserker, I.archer, I.seer];
  if (active.has("quartet")) npcs.push(pick([I.berserker, I.archer, I.seer], random));
  if (wave <= 6) npcs.push(I.shaman);
  const javelins = wave === 2 || wave === 3 ? wave - 1 : wave >= 5 ? 2 - (wave % 2) : 0;
  for (let i = 0; i < javelins; i++) npcs.push(I.javelin);
  if (wave >= 4) for (let i = 0; i < (wave <= 8 ? 1 : 2); i++) npcs.push(I.manticore);
  if (wave === 7 || wave === 8 || wave === 11) {
    for (let i = 0; i < (active.has("dynamic-duo") ? 2 : 1); i++) npcs.push(I.shockwave);
  }
  return npcs;
}

/**
 * The NPCs that join 40 seconds in (Wiki): the jaguar on waves 1-6, a shaman on 4-6 and 10-11,
 * the Minotaur on 7-11. Sol Heredit's wave has none.
 */
function reinforcements(wave, active) {
  const I = ids();
  const npcs = [];
  if (wave <= 6) npcs.push(I.jaguar);
  if ((wave >= 4 && wave <= 6) || wave === 10 || wave === 11) npcs.push(I.shaman);
  if (wave >= 7 && wave <= 11) npcs.push(active.has("red-flag") ? I.minotaurRouting : I.minotaur);
  return npcs;
}

function isFremennik(id) {
  const I = ids();
  return id === I.berserker || id === I.archer || id === I.seer;
}

function pick(list, random) {
  return list[Math.floor(random() * list.length)];
}

/** Whether a tile is clear of the arena's collision (a pillar, the seat's blocker). */
function open(tile, area) {
  const { RegionManager } = Shared.core();
  return (RegionManager.getClipping(tile.x, tile.y, 0, area) & RegionManager.BLOCKED_MASK) === 0;
}

/** Which of the trio an NPC id is; Quartet's extra warbander reuses one of the three ids. */
function trioKindOf(id) {
  const I = ids();
  return id === I.berserker ? "berserker" : id === I.archer ? "archer" : id === I.seer ? "seer" : null;
}

/**
 * The trio's tiles, by formation slot: each stands on the middle tile plus its own offset (capture),
 * and every one of them is a different tile. A tile the arena blocks moves outwards to the nearest
 * open one nobody else has.
 */
function trioTiles(base, area, withQuartet = false) {
  const kinds = withQuartet ? TRIO_KINDS : TRIO_KINDS.slice(0, 3);
  const taken = new Set();
  const tiles = new Map();
  for (const kind of kinds) {
    const [dx, dy] = TRIO_OFFSETS[kind];
    let tile = { x: base.x + dx, y: base.y + dy };
    if (taken.has(`${tile.x},${tile.y}`) || !open(tile, area)) {
      outer: for (let radius = 1; radius <= 3; radius++) {
        for (let dx2 = -radius; dx2 <= radius; dx2++) {
          for (let dy2 = -radius; dy2 <= radius; dy2++) {
            const option = { x: base.x + dx2, y: base.y + dy2 };
            if (taken.has(`${option.x},${option.y}`) || !open(option, area)) continue;
            tile = option;
            break outer;
          }
        }
      }
    }
    taken.add(`${tile.x},${tile.y}`);
    tiles.set(kind, tile);
  }
  return tiles;
}

/**
 * Where each NPC of a wave stands. The trio stands berserker north, archer west and seer east of
 * a random middle tile (Quartet's extra one to the south); the rest take distinct spawn points away
 * from the player - measured from where the player stands as the wave tick begins, i.e. the end of
 * the tick before it, not where they were at the Confirm click five ticks earlier (R3 w7: the
 * click tile was 3 from a point that spawned; the tile a tick before the wave was 5) - falling
 * back to any free point when every one is close.
 */
function placeWave(npcs, player, random = Math.random, area = null) {
  const where = { x: player.getLocation().getX(), y: player.getLocation().getY() };
  const base = {
    x: FREMENNIK_ZONE.minX + Math.floor(random() * (FREMENNIK_ZONE.maxX - FREMENNIK_ZONE.minX + 1)),
    y: FREMENNIK_ZONE.minY + Math.floor(random() * (FREMENNIK_ZONE.maxY - FREMENNIK_ZONE.minY + 1)),
  };
  const fremennik = npcs.filter(isFremennik);
  // Quartet's extra warbander has one of the trio's ids, so it takes the fourth (south) slot.
  const trio = fremennik.length > 0 ? trioTiles(base, area, fremennik.length > 3) : new Map();
  const claimed = new Set();
  const used = new Set();
  const far = (point) => Math.max(Math.abs(point.x - where.x), Math.abs(point.y - where.y)) > SPAWN_EXCLUSION;
  return npcs.map((id) => {
    if (isFremennik(id)) {
      const own = trioKindOf(id);
      const kind = trio.has(own) && !claimed.has(own) ? own : "quartet";
      claimed.add(kind);
      const tile = trio.get(kind) ?? trio.get(own);
      return { id, x: tile.x, y: tile.y, offset: TRIO_OFFSETS[kind] };
    }
    const free = SPAWN_POINTS.map((_, index) => index).filter((index) => !used.has(index));
    const preferred = free.filter((index) => far(SPAWN_POINTS[index]));
    const index = pick(preferred.length ? preferred : free.length ? free : SPAWN_POINTS.map((_, i) => i), random);
    used.add(index);
    return { id, ...SPAWN_POINTS[index] };
  });
}

/**
 * Quartet in the final wave (rsprox.net 1239's three runs and 1247's one, 4 of 4): Sol's wave has no
 * trio, but the extra warbander comes anyway, with the wave's hazards three ticks after he lands
 * (his add at 13376, the warbander's at 13379; 741 -> 744, 751 -> 754, 7613 -> 7616). It takes the
 * formation's own (south) slot - (1827,3110), (1826,3108), (1827,3106) and (1822,3105), every one
 * inside the trio's middle zone - and carries the human spawn animation like the trio's own.
 */
function solQuartetNpc(active, random = Math.random, area = null) {
  if (!active.has("quartet")) return null;
  const I = ids();
  const base = {
    x: FREMENNIK_ZONE.minX + Math.floor(random() * (FREMENNIK_ZONE.maxX - FREMENNIK_ZONE.minX + 1)),
    y: FREMENNIK_ZONE.minY + Math.floor(random() * (FREMENNIK_ZONE.maxY - FREMENNIK_ZONE.minY + 1)),
  };
  const tile = trioTiles(base, area, true).get("quartet");
  if (!tile) return null;
  return { id: pick([I.berserker, I.archer, I.seer], random), x: tile.x, y: tile.y, offset: TRIO_OFFSETS.quartet };
}

/** Reinforcements come through the gate nearer the player. */
function placeReinforcements(npcs, player, random = Math.random) {
  const gateY = player.getLocation().getY() >= GATE_NORTH_FROM_Y ? GATES.north : GATES.south;
  // Capture: two reinforcements share the gate's y but never its x (every pair in the normal-world
  // captures: R1 wave 10 puts the shaman on 1823 and the minotaur on 1824, wave 11 the shaman on
  // 1825 and the minotaur on 1824). The gate's tiles are drawn without replacement, and the tail
  // wraps around when a wave has more reinforcements than tiles.
  const xs = Array.from({ length: GATE_TILES }, (_, i) => GATE_MIN_X + i);
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return npcs.map((id, index) => ({ id, x: xs[index % GATE_TILES], y: gateY }));
}

module.exports = {
  SPAWN_POINTS, FREMENNIK_ZONE, REINFORCEMENT_TICKS, TRIO_OFFSETS, TRIO_KINDS, GATES, GATE_MIN_X, GATE_TILES, GATE_NORTH_FROM_Y,
  ids, startingNpcs, reinforcements, isFremennik, trioKindOf, placeWave, placeReinforcements, trioTiles, solQuartetNpc,
};
