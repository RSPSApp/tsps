"use strict";

/**
 * What a player knows of the Brimhaven Agility Arena, for sdk.data.server.bossFight("Brimhaven Agility Arena"): who is paid, the grid of
 * pillars, and what lies between each two of them. The places are the obstacle and trap units' own.
 */

const Shared = require("./Shared.BrimhavenAgilityArena");
const Obstacles = require("./Obstacles.BrimhavenAgilityArena");

const SIZE = 5;
/** How each obstacle is clicked, and about how long the whole gap takes. What has no option is walked into. */
const KINDS = {
  BALANCING_ROPE: { object: "Balancing rope", option: "Walk-on", ticks: 13 },
  LOG_BALANCE: { object: "Log balance", option: "Walk-on", ticks: 12 },
  BALANCING_LEDGE: { object: "Balancing ledge", option: "Walk-across", ticks: 13 },
  MONKEY_BARS: { object: "Monkey bars", option: "Swing-across", ticks: 15 },
  LOW_WALL: { object: "Low wall", option: "Climb-over", ticks: 10 },
  ROPE_SWING: { object: "Rope swing", option: "Swing-on", ticks: 9 },
  PLANK: { object: "Plank", option: "Walk-on", ticks: 12 },
  PILLAR: { object: "Pillar", option: "Jump-on", ticks: 11 },
  HAND_HOLDS: { object: "Hand holds", option: "Climb-across", ticks: 13 },
  PRESSURE_PAD: { ticks: 10 },
  FLOOR_SPIKES: { ticks: 10 },
  SPINNING_BLADES: { ticks: 11 },
  DARTS: { ticks: 17 },
  SAW_BLADES: { ticks: 15 },
};

/** The gap a line runs through: its axis and the pillar it starts at. */
function gapOf({ GRID }, { axis, at }, along) {
  const cell = (value, origin) => Math.floor((value - origin) / GRID.step);
  const across = (value, origin) => Math.round((value - origin) / GRID.step);
  return axis === "x" ? { axis, from: [cell(along, GRID.x), across(at, GRID.y)] } : { axis, from: [across(at, GRID.x), cell(along, GRID.y)] };
}

function bossFight(core) {
  const { GRID, LINES } = Obstacles;
  const { SAW_PAIRS, SAW } = require("./Area.BrimhavenAgilityArena");
  const gaps = new Map();
  const add = (gap, kind, more = {}) => gaps.set(`${gap.axis}${gap.from}`, { ...gap, kind, ...KINDS[kind], level: Shared.OBSTACLE_LEVEL[kind] ?? 1, ...more });
  for (const line of LINES) add(gapOf(Obstacles, line, line.ends[0]), line.kind);
  for (const span of Shared.TRAP_SPANS) add(gapOf(Obstacles, span, span.from), span.kind);
  for (const { x, y, dx, dy } of SAW_PAIRS) {
    const axis = dx ? "x" : "y";
    add(gapOf(Obstacles, { axis, at: dx ? y : x }, dx ? x : y), "SAW_BLADES", { tiles: [[x, y], [x + dx, y + dy]] });
  }
  // What the units do not list by place are the rope swings.
  for (let x = 0; x < SIZE; x++) for (let y = 0; y < SIZE; y++) {
    if (x < SIZE - 1 && !gaps.has(`x${[x, y]}`)) add({ axis: "x", from: [x, y] }, "ROPE_SWING");
    if (y < SIZE - 1 && !gaps.has(`y${[x, y]}`)) add({ axis: "y", from: [x, y] }, "ROPE_SWING");
  }
  return {
    npc: "Brimhaven Agility Arena",
    skill: { name: "agility" },
    fee: { npc: Shared.NPC.IZZY, option: "Pay", coins: Shared.ENTRY_FEE, varbit: 5964 },
    entrance: { object: "Ladder", option: "Climb-down", tile: [Shared.HUT.x, Shared.HUT.y, Shared.HUT.z] },
    // After a visit the ladder lets nobody down for a minute.
    refusal: "You've only just left the arena.",
    floor: { ...Shared.ARENA, z: Shared.ARENA_PLANE },
    // Who falls off a broken plank climbs back up from under the arena.
    below: { z: 0, object: "Climbing rope", option: "Climb" },
    grid: { ...GRID, z: Shared.ARENA_PLANE, size: SIZE },
    gaps: [...gaps.values()],
    brokenPlank: { id: Obstacles.BROKEN_PLANK_ID, safeLevel: 99 },
    saw: { up: SAW.ANIMATED },
    // The arrow stands over it for a minute.
    dispenser: { object: "Ticket Dispenser", option: "Tag", ticks: Shared.CYCLE_TICKS },
    reward: { ticket: core.CacheDefinitions.getItem(core.ItemIdentifiers.AGILITY_ARENA_TICKET_3).name, voucher: core.CacheDefinitions.getItem(core.ItemIdentifiers.BRIMHAVEN_VOUCHER).name },
  };
}

module.exports = { bossFight };
