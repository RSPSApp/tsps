"use strict";

/** What a player knows of Castle Wars (its lobby, both castles, their stairs and doors), for sdk.data.server.bossFight("Castle Wars"). */

const castleWarsData = require("./Data.CastleWars");
const { castleDoors } = require("./Doors.CastleWars");

const flat = (bounds) => [bounds.getX(), bounds.getY(), bounds.getX2(), bounds.getY2()];
const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });
const within = ([minX, minY, maxX, maxY], [x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY;

function bossFight(core) {
  const data = castleWarsData(core);
  const doors = castleDoors(core);
  const portals = Object.fromEntries(Object.entries(data.LOBBY_TEAMS).map(([id, team]) => [team ?? "guthix", Number(id)]));
  // The stairs and ladders from one floor of a castle to the next.
  const climbs = Object.entries(data.CLIMB_ROUTES).flatMap(([id, routes]) => routes.map(([from, to]) => ({ id: Number(id), from, to })))
    .filter(({ from, to }) => Math.abs(from[2] - to[2]) === 1);
  const teams = Object.fromEntries(Object.values(data.TEAM_DATA).map((team) => {
    const [barrierId, { crossings }] = Object.entries(data.ENERGY_BARRIERS).find(([, barrier]) => barrier.team === team.id);
    return [team.id, {
      name: team.name,
      cloak: team.capeId,
      banner: team.bannerId,
      waiting: flat(team.waitingBounds[0]),
      spawn: flat(team.respawnBounds),
      castle: data.CASTLES[team.id],
      stand: tile(team.standLocation),
      standard: team.safeStandId,
      stands: [team.safeStandId, team.emptyStandId],
      dropped: team.droppedFlagObjectId,
      climbs: climbs.filter(({ from }) => within(data.CASTLES[team.id], from)),
      // Out of its spawn room: the tile inside each barrier.
      barrier: { id: Number(barrierId), inside: crossings.map(([, from]) => from).filter((from) => within(flat(team.respawnBounds), from)) },
      doors: doors[team.id],
    }];
  }));
  return {
    npc: "Castle Wars",
    foyer: flat(data.LOBBY_BOUNDS[0]),
    portals,
    fields: [[2368, 3072, 2431, 3135], [2368, 9472, 2431, 9535]],
    teams,
    scores: { saradomin: data.SCORE_VARBIT.saradomin, zamorak: data.SCORE_VARBIT.zamorak },
    full: "team is full",
  };
}

module.exports = { bossFight };
