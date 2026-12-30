"use strict";

/** What a player knows of Guardians of the Rift (the temple's signs, the game's screen, the Wiki), for sdk.data.server.bossFight("Guardians of the Rift"). */

const Shared = require("./Shared.GuardiansOfTheRift");
const { ALTARS } = require("./Altars.GuardiansOfTheRift");
const Game = require("./Game.GuardiansOfTheRift");
const { PORTALS, MINE_TILE, RUBBLE, RUBBLE_AGILITY } = require("./Portals.GuardiansOfTheRift");
const { TILES, REPAIR_FRAGMENTS } = require("./Cells.GuardiansOfTheRift");
const { PILES } = require("./RiftGuardians.GuardiansOfTheRift");
const runecrafting = require("../../skills/Runecrafting.plugin");

function bossFight(core) {
  const { CacheDefinitions: cache } = core;
  const loc = (name) => cache.getLocId(name);
  const item = (name) => cache.getItem(cache.getObjId(name)).name;
  const varbit = (name) => cache.getVarbitId(name);
  const altars = runecrafting.altars();
  return {
    npc: "Guardians of the Rift",
    lobby: [Shared.LOBBY_TILE.x, Shared.LOBBY_TILE.y, 0],
    bank: [3618, 9474, 0],
    temple: Shared.TEMPLE,
    barrier: { object: "Barrier", option: "Quick-pass", y: Shared.BARRIER.y },
    guardians: ALTARS.map((altar) => ({
      id: loc(altar.guardian), index: altar.index, type: altar.type, tier: altar.tier, x: altar.tile[0], y: altar.tile[1],
      level: altars.get(loc(altar.altar)).level, altar: loc(altar.altar), exit: loc(altar.exit),
    })),
    enter: "Enter",
    craft: "Craft-rune",
    use: "Use",
    host: { npc: "The Great Guardian", option: "Power-up" },
    // The numbers of the game's screen, in order (docs/guardians-of-the-rift.md, script 5980).
    hud: { script: Shared.SCRIPT.HUD_UPDATE, values: ["elemental", "catalytic", "power", "most", "portal", "elementalAltar", "catalyticAltar", "guardians", "guardianLimit", "timer", "portalCloses"] },
    vars: { game: cache.getVarpId(Shared.VARP.GAME_ID), finished: varbit(Shared.VARBIT.FINISHED_GAME), elemental: varbit(Shared.VARBIT.ELEMENTAL_EARNED), catalytic: varbit(Shared.VARBIT.CATALYTIC_EARNED) },
    attackAt: Game.TIMING.ATTACK,
    items: {
      fragments: item(Shared.ITEM.FRAGMENTS), essence: item(Shared.ITEM.ESSENCE), stones: Shared.STONES.map(item), uncharged: item(Shared.ITEM.UNCHARGED_CELL), cells: Shared.ITEM.CELLS.map(item),
    },
    // Where fragments are cut: by the walls, and more a swing past the rubble.
    rocks: ["gotr_essence_tier_1", "gotr_essence_tier_1b", "gotr_essence_tier_1_large", "gotr_essence_tier_1_large_b"].map(loc),
    largeRocks: { id: loc("gotr_essence_tier_2"), option: "Mine", rubble: "Rubble", climb: "Climb", agility: RUBBLE_AGILITY, fromX: RUBBLE.east.x },
    hugeRocks: { id: loc("gotr_essence_tier_3"), portal: "Portal", toX: MINE_TILE.x + 4 },
    portals: Object.entries(PORTALS).map(([direction, { x, y }]) => ({ direction: Number(direction), x, y })),
    bench: { object: "Workbench", option: "Work-at" },
    pool: { object: "Deposit Pool", option: "Deposit-runes" },
    tables: { uncharged: { object: "Uncharged cells", option: "Take-10" }, weak: { object: "Weak cells", option: "Take" } },
    tiles: {
      at: TILES.map(({ x, y }) => ({ x, y })), option: "Place-cell",
      tiers: ["gotr_cell_tile_inactive", "gotr_cell_tile_tier1", "gotr_cell_tile_tier2", "gotr_cell_tile_tier3", "gotr_cell_tile_tier4"].map(loc),
      broken: { id: loc("gotr_cell_tile_broken_repairable"), option: "Repair", fragments: REPAIR_FRAGMENTS },
    },
    // A charged cell in one of these is a rift guardian, up to the screen's limit.
    piles: { ids: PILES.map((pile) => loc(pile.loc)), option: "Assemble" },
    prizes: { object: "<col=ffff00>Rewards Guardian</col>", option: "Search" },
    won: "successfully closed the rift",
    lost: "was defeated",
  };
}

module.exports = { bossFight };
