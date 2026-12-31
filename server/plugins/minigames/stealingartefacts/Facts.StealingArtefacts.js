"use strict";

/** What a player knows of stealing artefacts, for sdk.data.server.bossFight("Stealing artefacts"): Khaled, the six houses and the guards. */

const { patrolRoutes } = require("./Guards.StealingArtefacts");
const SPAWNS = require("../../../data/definitions/npc-spawns.json");
const Common = require("./Common.StealingArtefacts");

/** Each house's drawers and floor, by their loc (Common's header: the cache's `dump-loc Drawers`). */
const DRAWERS = {
  27771: [1767, 3750, 0], 27772: [1773, 3730, 1], 27773: [1764, 3735, 1],
  27774: [1749, 3735, 1], 27775: [1747, 3749, 1], 27776: [1750, 3763, 1],
};

/** How far an NPC strolls from its spawn without a radius of its own (NpcSpawnDefinitionLoader's default). */
const STROLL = 5;

function bossFight(core) {
  const { NpcIdentifiers: Npcs } = core;
  const guards = [Npcs.PATROLMAN, Npcs.PATROLMAN_2, Npcs.PATROLMAN_3, Npcs.PATROLWOMAN, Npcs.PATROLMAN_4, Npcs.PATROLWOMAN_2, Npcs.PATROLMAN_5, Npcs.PATROLMAN_6];
  const routes = patrolRoutes(Npcs);
  const patrols = SPAWNS.filter(({ id }) => guards.includes(id)).map(({ id, x, y, wanderRadius = STROLL }) => {
    const route = id === Npcs.PATROLMAN_6 ? [[x, y]] : routes.get(id);
    const radius = route ? 0 : wanderRadius;
    const points = route ?? [[x, y]];
    const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
    return { id, post: [x, y], scripted: !!route,
      minX: Math.min(...xs) - radius, maxX: Math.max(...xs) + radius,
      minY: Math.min(...ys) - radius, maxY: Math.max(...ys) + radius };
  });
  const posts = patrols.map(patrol => patrol.post);
  const { CacheDefinitions, ItemIdentifiers: Items } = core;
  const itemName = (id) => CacheDefinitions.getItem(id).name;
  return {
    npc: "Stealing artefacts",
    level: Common.THIEVING_LEVEL,
    picks: Common.LOCKPICKS.map(itemName),
    captain: { npc: "Captain Khaled", option: "Talk-to", tile: [1845, 3754, 0], answers: ["Looking for any help?", "I have what it takes."] },
    houses: Common.HOUSES.map(({ label, drawer }) => ({ label, id: drawer, tile: DRAWERS[drawer] })),
    drawers: { option: "Pick-lock" },
    ladder: { object: "Ladder", option: "Climb" },
    artefacts: [Items.STOLEN_PENDANT, Items.STOLEN_GARNET_RING, Items.STOLEN_CIRCLET, Items.STOLEN_FAMILY_HEIRLOOM, Items.STOLEN_JEWELRY_BOX].map(itemName),
    // Idle bounds include the full circuit or shuttle, both stationary posts and the south-west wanderer.
    guards: { names: ["Patrolman", "Patrolwoman"], sight: Common.SIGHT_RADIUS, stroll: STROLL, patrols, posts },
    // The streets the guards walk, and where on the way back they are left behind.
    streets: { minX: 1737, maxX: 1800, minY: 3718, maxY: 3781, z: 0 },
    away: [1798, 3747, 0],
  };
}

module.exports = { bossFight };
