"use strict";

/** What a player knows of Soul Wars (its lobby, the arena's map tiles, its creatures and items), for sdk.data.server.bossFight("Soul Wars"). */

const data = require("../data/soul-wars.json");

/** Each base: the tiles inside its walls, and one of its barriers with the tile before it (the cache map: "Blue Barrier", "Red Barrier"). */
const BASES = {
  blue: { barrier: [2140, 2911], inside: [2140, 2910], box: [2136, 2900, 2143, 2910] },
  red: { barrier: [2279, 2919], inside: [2278, 2919], box: [2271, 2914, 2278, 2924] },
};

const bossFight = {
  npc: "Soul Wars",
  foyer: data.lobby.bounds,
  arrive: data.lobby.arrive,
  waiting: data.lobby.waiting,
  waitingBarrier: data.lobby.barrier,
  teams: Object.fromEntries(Object.keys(data.bases).map((team) => [team, { ...BASES[team], avatar: data.avatars[team].name, avatarTile: data.avatars[team].tile.slice(0, 2) }])),
  places: Object.values(data.control).map(({ name, zone, holder }) => ({ name, zone, holder })),
  obelisk: data.obelisk.tile,
  sanctuaries: Object.values(data.graveyards).map(({ respawn, barrierTiles }) => ({ respawn, barriers: barrierTiles.map(([x, y]) => [x, y]) })),
  souls: [...data.creatures.weak.npcs, ...data.creatures.strong.npcs],
  fragment: data.items.fragment,
  bandages: data.items.bandages,
  potions: data.items.potions,
  // The tables in each base, and how many to take at a time (1, 5, 10 or X): forty doses keep the activity bar up for a whole game.
  supplies: [{ table: "Bandage table", items: [data.items.bandages], take: 5 }, { table: "Potion of power table", items: data.items.potions, take: 10 }],
  players: { game: data.minPlayers, floor: data.minPlayersFloor },
  rewarded: data.messages.zealFirst.split("{")[0],
  removed: data.messages.inactive,
  ending: { won: "team was victorious!", draw: data.messages.draw },
};

module.exports = { bossFight };
