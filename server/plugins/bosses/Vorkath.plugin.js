/**
 * Vorkath, post-quest form (https://oldschool.runescape.wiki/w/Vorkath): poke her awake on
 * Ungael and fight her with melee, magic, ranged, three dragonfire tiers and the deadly
 * fireball, alternating acid/rapid-fire and freeze/zombified-spawn specials every six
 * standards, with the boss health bar. A death in the crater leaves the items with Torfinn
 * (Retrieval.Vorkath). Drops roll automatically from
 * data/definitions/npc-drops.json.
 */
const Banks = require("./Banks.Bosses");
const Shared = require("./vorkath/Shared.Vorkath");
const Wake = require("./vorkath/Wake.Vorkath");
const Combat = require("./vorkath/Combat.Vorkath");
const Specials = require("./vorkath/Specials.Vorkath");
const Area = require("./vorkath/Area.Vorkath");
const Hud = require("./vorkath/Hud.Vorkath");
const CombatAchievements = require("./vorkath/CombatAchievements.Vorkath");
const Retrieval = require("./vorkath/Retrieval.Vorkath");
const { initDragonfireProtectionCoreAccess } = require("../combat/DragonfireProtection");

function describeEncounters({ npcIds }) {
  npcIds.add(Shared.AWAKE_ID);
  npcIds.add(Shared.QUEST_AWAKE_ID);
}

/** Her shots land 2 or 3 ticks after they leave. */
const ICE_FLIGHT_TICKS = 2;
const ROCKS = "Ice chunks";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: Shared.AWAKE_ID,
  restingStyle: "magic",
  bank: Banks.SEERS_VILLAGE,
  minions: [Shared.SPAWN_ID],
  minionSpell: "Crumble Undead",
  lair: { ...Area.CRATER, z: 0 },
  projectiles: {
    // Its half blast reaches one tile round where it lands.
    [Combat.FIREBALL_PROJECTILE]: { area: 1, landsAfter: Combat.FIREBALL_FLIGHT.duration / 30 },
    // The icy breath: she takes no damage until the spawn that follows it is gone.
    [Specials.ICE_PROJECTILE]: { immuneFor: ICE_FLIGHT_TICKS + Specials.SPAWN_LANDS_AFTER + 1 },
    [Specials.ACID_PROJECTILE]: { area: 0, landsAfter: Shared.ACID_POOL_LAND_DELAY },
  },
  // From the acid on, a shot a tick at wherever the player stands.
  animations: { [Specials.ACID_ANIMATION]: { keepMoving: Shared.ACID_FORCE_END_TICKS, landsAfter: Shared.ACID_POOL_LAND_DELAY } },
  pools: [Shared.ACID_POOL_OBJECT],
  wokenBy: { npcs: [Shared.SLEEPING_ID], option: "Poke" },
  entrance: { object: ROCKS, tile: Area.OUTSIDE_TILE, options: { private: "Climb-over" } },
  exit: { object: ROCKS, option: "Climb-over", tile: [...Shared.TELEPORT_TILE, 0] },
};

module.exports = {
  bossFight,
  name: "Vorkath",
  description: "Vorkath after Dragon Slayer II: wake her on Ungael, fight her fireballs and acid, rapid-fire and freeze specials, with Torfinn returning items on death.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    initDragonfireProtectionCoreAccess(api);
    Wake.attach(api);
    Combat.attach(api);
    Specials.attach(api);
    Area.attach(api);
    api.onCustomEvent("league:can-summon-guardian", Area.refuseGuardian);
    Hud.attach(api);
    CombatAchievements.attach(api);
    Retrieval.attach(api);
  },
};
