"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/leviathan.json");
const { DESTINATIONS } = require("../../items/RingOfShadows.plugin");

const { arena, cache: names, inferred, normal, normalLightning, normalSmoke, normalStun, roar, site } = data;
const TELEPORT = DESTINATIONS.find(({ label }) => label === "The Scar");
/** The island the player rows to, from its boat to the far side of the water round the arena. */
const lair = { minX: site.islandBoat[0] - 5, maxX: arena.east + 4, minY: arena.south - 6, maxY: arena.north + 7, z: 0 };
/** Its bite reaches whoever stands on the arena's inner edge, so many tiles from its body. */
const BITE_REACH = 2;
/** Its orbs fly this short once they come one a tick: time to stun it, which also slows them down again. */
const FAST_FLIGHT = 3;
/** Under this share of its hitpoints nothing stuns it any more. */
const ENRAGED = 0.2;
/** Rocks it throws one after another at where the player stands. */
const RAIN_ROCKS = 10;

const [cornerX, cornerY] = [0, 1].map((axis) => arena.pathCorners.map((corner) => corner[axis]));

function bossFight({ CacheDefinitions: cache }) {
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
    keepOff: BITE_REACH,
    // How long an orb flies gets shorter with every volley: as long as the client draws it.
    projectiles: {
      ...Object.fromEntries(["magic", "ranged", "melee"].map((style) => [gfx(style), { style }])),
      [gfx("debris")]: { area: 0 },
      [gfx("smokeBoulder")]: { area: 0 },
    },
    fallingGraphics: {
      ...Object.fromEntries(["roarRubble0", "roarRubble1", "roarRubble2", "roarRubble3", "fallingBreak0", "fallingBreak1"].map((key) => [gfx(key), rock])),
      [gfx("lightningGround")]: { landsAfter: inferred.lightningDelayTicks },
    },
    animations: {
      [seq("lightning")]: { keepMoving: normalLightning.firstWarningTicks + normalLightning.pulses, landsAfter: normalLightning.firstWarningTicks, pauses: true },
      [seq("smoke")]: { keepMoving: normalSmoke.firstThrowTicks - normalSmoke.startTicks + RAIN_ROCKS, landsAfter: normalSmoke.firstThrowTicks, pauses: true },
    },
    // Only a rock of the same rain stops the blast that ends it.
    cover: {
      from: { x: arena.centre[0], y: arena.centre[1] }, objects: [loc("debris")], animations: {},
      rain: { animation: seq("smoke"), over: normalSmoke.firstThrowTicks - normalSmoke.startTicks + RAIN_ROCKS - 1, landsAfter: normalSmoke.blastTicks - normalSmoke.startTicks },
    },
    // Behind it (Model.behind): this far back from its middle, and no further aside.
    stun: {
      spells: ["Shadow Barrage", "Shadow Blitz", "Shadow Burst", "Shadow Rush"], says: "Your spell stuns the Leviathan!", flies: FAST_FLIGHT, above: ENRAGED,
      lasts: normalStun.resetTicks - normalStun.messageTicks + normal.stunTicks, back: 4, aside: 4,
    },
    // Once it is enraged its orbs pierce a prayer, but not by the one that walks round it.
    aura: { npc: npc("pathfinder"), reach: normal.auraRadius, round: { minX: Math.min(...cornerX), maxX: Math.max(...cornerX), minY: Math.min(...cornerY), maxY: Math.max(...cornerY) } },
    arena: { minX: arena.west, maxX: arena.east, minY: arena.south, maxY: arena.north, z: 0, first: true, way: { object: loc("entry"), option: "Climb", tile: site.handholds } },
    entrance: { object: "Rowboat", options: { private: "Travel" }, tile: site.campReturn },
    // Its boat takes a player from the arena only once they have killed it.
    exit: { object: loc("boatLeave"), option: "Leave" },
    // With an orb in the bag the way to the fight asks whether to use it up for the awakened form.
    declines: "awakener's orb",
    teleport: { item: "Ring of shadows", option: "Teleport", pick: TELEPORT.label, tile: TELEPORT.tile },
  };
}

module.exports = { bossFight };
