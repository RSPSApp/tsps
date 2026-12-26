/**
 * Sarachnis, mother of the temple spiders, in the Forthos Dungeon burial tomb
 * (Wiki: Sarachnis; docs/sarachnis.md): the multi-combat lair with its boss HUD,
 * the webs and thick-web entrance with rented private instances, and the fight -
 * melee/ranged standards, the web every fourth attack with its sprint, the 5/10
 * heal on successful hits, and the spawns at 66% and 33% health.
 */
const Banks = require("./Banks.Bosses");
const Common = require("./sarachnis/Common.Sarachnis");
const Fight = require("./sarachnis/Fight.Sarachnis");
const Lair = require("./sarachnis/Lair.Sarachnis");
const Entrance = require("./sarachnis/Entrance.Sarachnis");

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: Common.BOSS_ID,
  restingStyle: "melee",
  bank: Banks.HOSIDIUS,
  minions: [Common.MELEE_SPAWN_ID, Common.MAGE_SPAWN_ID],
  lair: { ...Common.LAIR, z: 0 },
  projectiles: {
    [Common.PROJECTILE_ID.ranged]: { style: "ranged" },
    [Common.PROJECTILE_ID.minionMage]: { style: "magic" },
  },
  entrance: { object: Common.ENTRANCE_ID, tile: Common.OUTSIDE_TILE, options: { public: "Quick-enter" } },
  // The map holds only the entrance's web, which from inside lets the player back out (Entrance.Sarachnis.js).
  exit: { object: Common.ENTRANCE_ID, option: "Quick-enter" },
};

module.exports = {
  bossFight,
  name: "Sarachnis",
  description: "Sarachnis in Forthos Dungeon: the multi-combat lair, boss HUD, webs, rented private instances, and the fight with spawns at 66% and 33%.",
  members: true,
  register(api) {
    Common.init(api);
    Fight.attach(api);
    Lair.attach(api);
    Entrance.attach(api);
  },
};
