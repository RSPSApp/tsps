"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/whisperer.json");
const { ACTIVATION } = require("./Specials.Whisperer");
const { DESTINATIONS } = require("../../items/RingOfShadows.plugin");

const { binding, items, messages, npcs, objects, projectiles, site, soulSets, specials, volley } = data;
const [minX, maxX, minY, , z] = site.arena;
const [arrivalX, arrivalY] = site.arrival;
const TELEPORT = DESTINATIONS.find(({ label }) => label === "Lassar Undercity");
/** A tentacle strikes the four tiles before it this long after it comes up (docs/whisperer.md: +3). */
const TENTACLE = { landsAfter: 3, length: 4 };
/** Ticks from the announcement, a tick after she vanishes, to each of her three screeches. */
const SCREECHES = [17, 23, 29].map((after) => after - 1);
/** The fragment goes dead this long after a screech is announced. */
const SCREECH_SWITCH = 14 - 1;
const plain = (text) => text.replace(/<[^>]+>/g, "");

const bossFight = {
  npc: npcs.boss,
  restingStyle: "ranged",
  bank: Banks.EDGEVILLE,
  bySpell: true,
  lair: { minX, maxX, minY, maxY: arrivalY + 1, z },
  floor: { minX: data.site.tentacleBounds[0], maxX: data.site.tentacleBounds[1], minY: data.site.tentacleBounds[2], maxY: arrivalY, z },
  centre: [site.boss[0] + 1, site.boss[1] + 7, z],
  // Beside her she strikes with both arms.
  keepOff: 1,
  projectiles: Object.fromEntries(["ranged", "magic"].map((style) => [projectiles[style], { style, landsAfter: volley.impactTicks }])),
  fallingGraphics: {},
  wokenBy: { npcs: [npcs.figure], option: "Disturb" },
  // The Shadow Realm lies under the cathedral, tile for tile: over there with the fragment, while it glows. A player knows by the place where they are.
  realm: { offset: -site.realmOffset, item: items.fragmentActive, option: "Activate" },
  pools: [objects.seedDark],
  rays: { npc: npcs.tentacle, ...TENTACLE },
  // Her arms hold the player for as long as it takes her to come: a spell that freezes her breaks it.
  grasp: { form: npcs.melee, style: "melee", spells: ["Ice Barrage", "Ice Blitz", "Ice Burst", "Ice Rush"], every: binding.pursuitTicks },
  specials: {
    leeches: { says: plain(messages.seeds), from: ACTIVATION.seeds - 1, light: objects.seedLight, dark: objects.seedDark, over: data.specialTimer.ticks.seeds + ACTIVATION.seeds },
    screech: {
      says: plain(messages.screech), from: ACTIVATION.screech - 1, until: SCREECH_SWITCH, blasts: SCREECHES, wear: 20, hitpoints: specials.columnHeadbar.maximum,
      columns: [npcs.column, npcs.columnShadow], bar: specials.columnHeadbar.id, size: 2, over: SCREECHES.at(-1) + 3,
    },
    souls: {
      says: plain(messages.souls), from: ACTIVATION.souls - 1, npcs: [npcs.soulShadow], over: ACTIVATION.souls + data.specialTimer.ticks.souls,
      // The smallest set is the soonest whole, and one whole set is enough.
      sets: soulSets.map(({ phrase, size }) => ({ says: phrase, size })),
    },
  },
  // No door: the last step of the way in is the doorway itself.
  entrance: { step: { x: arrivalX, y: data.site.doorway[2] }, options: { private: "Walk in" }, tile: [arrivalX, data.site.doorway[2] + 2, z] },
  exit: { object: "Tentacle", option: "Leave" },
  // With an orb in the bag the way to the fight asks whether to use it up for the awakened form.
  declines: "awakener's orb",
  teleport: { item: "Ring of shadows", option: "Teleport", pick: TELEPORT.label, tile: TELEPORT.tile },
};

module.exports = { bossFight };
