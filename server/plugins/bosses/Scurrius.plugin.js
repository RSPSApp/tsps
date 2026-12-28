/**
 * Scurrius, the Rat King, in the Varrock Sewers (Wiki: Scurrius; docs/scurrius.md): his lair
 * with its public room and private instances, the fight, the food piles, the kill count and loot,
 * Historian Aldo's spine trades, the sewer rat patrol, and Combat Achievements.
 */
const Banks = require("./Banks.Bosses");
const Common = require("./scurrius/Common.Scurrius");
const Fight = require("./scurrius/Fight.Scurrius");
const Lair = require("./scurrius/Lair.Scurrius");
const FoodPile = require("./scurrius/FoodPile.Scurrius");
const Kills = require("./scurrius/Kills.Scurrius");
const Aldo = require("./scurrius/Aldo.Scurrius");
const Patrol = require("./scurrius/Patrol.Scurrius");
const CombatAchievements = require("./scurrius/CombatAchievements.Scurrius");

function describeEncounters({ npcIds }) {
  npcIds.add(Common.PUBLIC_ID);
  npcIds.add(Common.SOLO_ID);
}

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const landsAfter = Fight.PROJECTILE.end / 30;
const bossFight = {
  npc: Common.PUBLIC_ID,
  restingStyle: "melee",
  bank: Banks.VARROCK_EAST,
  minions: [Common.RAT_ID],
  lair: { ...Common.LAIR, z: 0 },
  floor: Common.FLOOR,
  projectiles: {
    [Common.GFX.magicProjectile]: { style: "magic", landsAfter },
    [Common.GFX.rangedProjectile]: { style: "ranged", landsAfter },
  },
  fallingGraphics: { [Common.GFX.debris]: { landsAfter: Fight.ROCKFALL_LAND_TICKS } },
  entrance: { tile: Common.OUTSIDE_TILE, ...Lair.ENTRANCE },
  exit: Lair.EXIT,
  healing: { ...FoodPile.PILE, cooldownVarbit: FoodPile.COOLDOWN_VARBIT },
};

module.exports = {
  bossFight,
  name: "Scurrius",
  description: "Scurrius in the Varrock Sewers: the public and private lair, the fight, food piles, kill count, loot and Historian Aldo's lamps.",
  members: true,
  register(api) {
    Common.init(api);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Fight.attach(api);
    Lair.attach(api);
    FoodPile.attach(api);
    Kills.attach(api);
    Aldo.attach(api);
    Patrol.attach(api);
    CombatAchievements.attach(api);
  },
};
