"use strict";

/** What a player knows of Pest Control (the outpost, the island, its portals), for sdk.data.server.bossFight("Pest Control"). */

const { ItemIdentifiers } = require("../../../src/main/typescript/elvarg/util/ItemIdentifiers");
const { places } = require("../PestControl.plugin");

const box = (boundary) => [boundary.getX(), boundary.getY(), boundary.getX2(), boundary.getY2()];
const tile = (location) => ({ x: location.getX(), y: location.getY() });

function bossFight() {
  const { BOATS, PORTALS, GAME_BOUNDS, KNIGHT_LOCATION, MIN_PLAYERS, GAME_OVERLAY, PORTAL_HEALTH_LINE, TORCHER_REACH } = places();
  return {
    npc: "Pest Control",
    island: box(GAME_BOUNDS),
    knight: tile(KNIGHT_LOCATION),
    least: MIN_PLAYERS,
    landers: Object.fromEntries(BOATS.map((boat) => [boat.key, {
      level: boat.level, gangplank: boat.gangplankId, jetty: tile(boat.returnLocation), deck: box(boat.waitingBounds), points: boat.points,
    }])),
    // A portal is another NPC once its shield is down.
    portals: PORTALS.map(({ key, name, x, y, spawnX, spawnY }, index) => ({ key, name, x, y, stand: { x: spawnX, y: spawnY }, health: PORTAL_HEALTH_LINE + index })),
    // Its health is on the game's screen, on the line above; its shield going down is told in the chat.
    screen: GAME_OVERLAY,
    dropped: "portal shield has dropped",
    shielded: [...new Set(BOATS.flatMap((boat) => boat.shieldedIds))],
    open: [...new Set(BOATS.flatMap((boat) => boat.unshieldedIds))],
    healer: "Spinner",
    blocker: "Brawler",
    // These go for the gates and barricades; the rest for the knight, from as far as the reach.
    breakers: ["Ravager", "Splatter"],
    reach: TORCHER_REACH,
    others: ["Void Knight", "Squire", "Portal"],
    // The Squire's words after a game, and the coins that come with the points.
    pay: ItemIdentifiers.COINS,
    awarded: "awarded you",
    lost: "was killed",
  };
}

module.exports = { bossFight };
