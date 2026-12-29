/**
 * Araxxor, in the Morytania spider lair (https://oldschool.runescape.wiki/w/Araxxor):
 * a solo instance with the nine eggs, melee/magic/ranged standards, an acid special every
 * seventh attack that follows the first egg's colour, the enrage at 25% with "Skree!"
 * cleaves, and a harvestable corpse. Drops roll from data/definitions/npc-drops.json's
 * araxxor table when the corpse is harvested or destroyed. Her Combat Achievements are decided
 * by the fight (CombatAchievements.Araxxor.js).
 */
const Banks = require("./Banks.Bosses");
const Shared = require("./araxxor/Shared.Araxxor");
const Area = require("./araxxor/Area.Araxxor");
const Combat = require("./araxxor/Combat.Araxxor");
const Specials = require("./araxxor/Specials.Araxxor");
const Minions = require("./araxxor/Minions.Araxxor");
const Corpse = require("./araxxor/Corpse.Araxxor");
const Hud = require("./araxxor/Hud.Araxxor");
const Commands = require("./araxxor/Commands.Araxxor");
const CombatAchievements = require("./araxxor/CombatAchievements.Araxxor");
const Scoreboard = require("./araxxor/Scoreboard.Araxxor");

/** What a client calls the tunnel into the lair and the one out of it (multilocs, nameless of their own), and where a player lands inside (loc-teleports.json, 54161 and 54274). */
const WEB_TUNNEL = "Web tunnel";
const INSIDE_TILE = [3647, 9815, 0];

const { minX, maxX, minY, maxY } = Shared.LAIR;
const lair = { minX, maxX, minY, maxY, z: 0 };
/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: Shared.BOSS_ID,
  restingStyle: "melee",
  bank: Banks.CANIFIS,
  // A Ruptura runs up, stops and bursts; the blast is a tick behind.
  burster: { npc: Shared.MINION_ID.ruptura, near: Minions.RUPTURA_REACH, landsAfter: Minions.RUPTURA_PRIME_TICKS + 1, length: Shared.RUPTURA_PLAYER_DAMAGE.length - 1 },
  minions: Object.values(Shared.MINION_ID),
  projectiles: {
    [Shared.PROJECTILE.ranged.id]: { style: "ranged", landsAfter: Shared.DISTANT_HIT_TICKS },
    [Shared.PROJECTILE.magic.id]: { style: "magic", landsAfter: Shared.DISTANT_HIT_TICKS },
    [Shared.PROJECTILE.spray.id]: { area: 0 },
  },
  animations: {
    [Specials.SPECIAL_ANIMATION.ball]: { shape: "under", length: (Shared.BALL_SIZE - 1) / 2, landsAfter: Specials.BALL_LANDS_TICKS },
    [Combat.BOSS_ANIMATIONS.cleave]: { shape: "under", length: 0, landsAfter: Combat.CLEAVE_LAND_TICKS },
  },
  // By the player's weaker defence roll: magic, in melee armour.
  fromAfar: "magic",
  pools: [Shared.ACID_POOL_OBJECT],
  lair,
  centre: [Shared.CENTRE_TILE[0] + Shared.SIZE, Shared.CENTRE_TILE[1], 0],
  remains: { npcs: [Shared.CORPSE_ID], option: "Harvest", slots: 0 },
  entrance: { object: WEB_TUNNEL, tile: Area.OUTSIDE_TILE, options: { private: "Squeeze-through" } },
  exit: { object: WEB_TUNNEL, option: "Squeeze-through", tile: INSIDE_TILE },
};

function describeEncounters({ npcIds }) {
  npcIds.add(Shared.BOSS_ID);
}

module.exports = {
  bossFight,
  name: "Araxxor",
  description: "Araxxor in the Morytania spider lair: a solo instance with eggs, acid specials, the 25% enrage, a harvestable corpse and Combat Achievements.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Combat.attach(api);
    Specials.attach(api);
    Minions.attach(api);
    Corpse.attach(api);
    Area.attach(api);
    Hud.attach(api);
    CombatAchievements.attach(api);
    Scoreboard.attach(api);
    Commands(api);
  },
};
