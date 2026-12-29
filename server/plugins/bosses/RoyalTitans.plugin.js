/**
 * The Royal Titans: Branda the Fire Queen and Eldric the Ice King in the Asgarnian Ice
 * Dungeon (https://oldschool.runescape.wiki/w/Royal_Titans). A 1-2 player instance behind
 * the entrance tunnel: melee stomps with a shared 5x3 telegraph, elemental rows and
 * elementals while mobile, the teleport onto the arena at 35% with the arena-wide
 * Elemental Blast, and one corpse claim (Loot / Sacrifice / Take pages) per player per
 * kill with contribution-scaled drops. Combat Achievements are decided by the fight
 * (CombatAchievements.RoyalTitans.js). Full behaviour in docs/royal-titans.md.
 */
const Banks = require("./Banks.Bosses");
const Shared = require("./royaltitans/Shared.RoyalTitans");
const Area = require("./royaltitans/Area.RoyalTitans");
const Combat = require("./royaltitans/Combat.RoyalTitans");
const Specials = require("./royaltitans/Specials.RoyalTitans");
const Minions = require("./royaltitans/Minions.RoyalTitans");
const Corpse = require("./royaltitans/Corpse.RoyalTitans");
const Hud = require("./royaltitans/Hud.RoyalTitans");
const Commands = require("./royaltitans/Commands.RoyalTitans");
const CombatAchievements = require("./royaltitans/CombatAchievements.RoyalTitans");


/** From the safe tile's timer to the blast's last pulse. */
const lastPulse = Shared.BLAST_FIRE_TICKS + Shared.BLAST_PULSE_OFFSETS[Shared.BLAST_PULSE_OFFSETS.length - 1];
const { minX: laneWest, maxX: laneEast } = Shared.BLAST_AREA;
const [arenaX, arenaY] = Shared.ARENA_ORIGIN;
const arenaSize = Shared.ARENA_CHUNKS * 8;
/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: Shared.BRANDA_ID,
  restingStyle: "melee",
  bank: Banks.FALADOR_WEST,
  names: [Shared.BRANDA_ID, Shared.ELDRIC_ID],
  // Each on its own side of the lane, seldom in reach of a blade; ranged attacks are six times as accurate from afar.
  forms: { [Shared.BRANDA_ID]: { style: "ranged", uses: "melee" }, [Shared.ELDRIC_ID]: { style: "ranged", uses: "melee" } },
  lair: { minX: arenaX, maxX: arenaX + arenaSize - 1, minY: arenaY, maxY: arenaY + arenaSize - 1, z: 0 },
  floor: { minX: laneWest, maxX: laneEast, minY: Specials.ROW_BAND_MIN, maxY: Specials.ROW_BAND_MAX, z: 0 },
  centre: [laneWest + 2, Shared.BLAST_SAFE_ROWS[1], 0],
  fallingGraphics: {
    [Shared.ROW_SPAWN_GFX.fire]: { landsAfter: Shared.ROW_SPAWN_TICKS },
    [Shared.ROW_SPAWN_GFX.ice]: { landsAfter: Shared.ROW_SPAWN_TICKS },
    [Shared.TELEPORT_GRID_GFX.fire]: { landsAfter: Shared.TELEPORT_LAND_TICKS },
    [Shared.TELEPORT_GRID_GFX.ice]: { landsAfter: Shared.TELEPORT_LAND_TICKS },
  },
  walls: [Shared.FIRE_ROW_ID, Shared.ICE_ROW_ID],
  shelter: { npc: Shared.SAFE_TIMER_NPC_ID, lasts: lastPulse },
  remains: { npcs: [Shared.BRANDA_CORPSE_ID, Shared.ELDRIC_CORPSE_ID], option: "Loot", slots: 0 },
  entrance: { object: Shared.ENTRANCE_OBJECT, tile: Shared.OUTSIDE_LANDING, options: { private: "Quick-start" }, confirm: "Yes." },
  exit: { object: Shared.EXIT_OBJECT, option: "Quick-escape" },
};

function describeEncounters({ npcIds }) {
  for (const id of [Shared.BRANDA_ID, Shared.ELDRIC_ID, Shared.FIRE_MINION_ID, Shared.ICE_MINION_ID]) npcIds.add(id);
}

module.exports = {
  bossFight,
  name: "RoyalTitans",
  description: "Branda and Eldric in the Asgarnian Ice Dungeon: a 1-2 player instance with stomps, elemental rows, Elemental Blast and per-player corpse claims.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Shared.init(api);
    Combat.attach(api);
    Specials.attach(api);
    Minions.attach(api);
    Corpse.attach(api);
    Area.attach(api);
    Hud.attach(api);
    CombatAchievements.attach(api);
    Commands(api);
  },
};
