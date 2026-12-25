/**
 * Amoxliatl (https://oldschool.runescape.wiki/w/Amoxliatl), from plugins/bosses/data/amoxliatl.json,
 * as captured beneath the Ruins of Tapoyauik: her door once The Heart of Darkness is done, a
 * chamber of the player's own, the fight, her unstable ice and the kill. Each lives in
 * ./amoxliatl/. See docs/amoxliatl.md.
 */
const Banks = require("./Banks.Bosses");
const Common = require("./amoxliatl/Common.Amoxliatl");
const Chamber = require("./amoxliatl/Chamber.Amoxliatl");
const Fight = require("./amoxliatl/Fight.Amoxliatl");
const UnstableIce = require("./amoxliatl/UnstableIce.Amoxliatl");
const CombatAchievements = require("./amoxliatl/CombatAchievements.Amoxliatl");
const Scoreboard = require("./amoxliatl/Scoreboard.Amoxliatl");

function describeEncounters({ npcIds }) {
  npcIds.add(Common.data.npcs.boss);
  npcIds.add(Common.data.npcs.quest);
}

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
function bossFight({ npcs, door, instance, arena, exits, spikes, pools, icicle }) {
  const [minX, minY] = [instance.sourceChunkX * 8, instance.sourceChunkY * 8];
  const across = instance.chunks * 8 - 1;
  return {
    npc: npcs.boss,
    restingStyle: "magic",
    bank: Banks.QUETZACALLI_GORGE,
    minions: [npcs.iceBlock],
    lair: { minX, maxX: minX + across, minY, maxY: minY + across, z: 0 },
    floor: {
      minX: Math.min(...arena.rows.map(([, from]) => from)), maxX: arena.pathFromX - 1,
      minY: Math.min(...arena.rows.map(([y]) => y)), maxY: Math.max(...arena.rows.map(([y]) => y)), z: 0,
    },
    projectiles: { [icicle.projectile.id]: { style: "magic", landsAfter: icicle.impactTicks } },
    fallingGraphics: { [spikes.spotanim]: { landsAfter: spikes.damageTicks } },
    pools: [pools.id],
    centre: arena.centre,
    entrance: { object: "Door", tile: door.outside, options: { private: "Pass-through" } },
    exit: { object: exits.id, option: "Quick-exit" },
  };
}

module.exports = {
  get bossFight() { return bossFight(Common.data); },
  name: "Amoxliatl",
  description: "Amoxliatl beneath the Ruins of Tapoyauik: her door after The Heart of Darkness, a private chamber, the fight with unstable ice, and the kill.",
  members: true,
  register(api) {
    Common.init(api);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Chamber.attachChamber(api);
    Fight.attachFight(api);
    UnstableIce.attachUnstableIce(api);
    require("./amoxliatl/Kills.Amoxliatl")(api);
    CombatAchievements.attachCombatAchievements(api);
    Scoreboard.attachScoreboard(api);
    require("./amoxliatl/Commands.Amoxliatl")(api);
  },
};
