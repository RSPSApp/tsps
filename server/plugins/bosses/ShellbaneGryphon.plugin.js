/**
 * The Shellbane gryphon (https://oldschool.runescape.wiki/w/Shellbane_gryphon), from
 * plugins/bosses/data/shellbane-gryphon.json: its private cave under the Great Conch, its attacks,
 * the knockback, spit and whirlwind specials, the kill, and Elder Nama's rules and scoreboard. Each lives in ./shellbane/.
 */
const Banks = require("./Banks.Bosses");
const Common = require("./shellbane/Common.ShellbaneGryphon");
const Cave = require("./shellbane/Cave.ShellbaneGryphon");
const Combat = require("./shellbane/Combat.ShellbaneGryphon");
const Kills = require("./shellbane/Kills.ShellbaneGryphon");
const Nama = require("./shellbane/Nama.ShellbaneGryphon");
const Scoreboard = require("./shellbane/Scoreboard.ShellbaneGryphon");
const Achievements = require("./shellbane/CombatAchievements.ShellbaneGryphon");


function describeEncounters({ npcIds }) {
  npcIds.add(Common.ids.npcs.boss);
}

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
function bossFight({ data: { cave, spit }, ids }) {
  const box = ([minX, maxX, minY, maxY]) => ({ minX, maxX, minY, maxY, z: 0 });
  return {
    npc: ids.npcs.boss,
    restingStyle: "melee",
    bank: Banks.GREAT_CONCH,
    lair: box(cave.bounds),
    floor: box(cave.floor),
    projectiles: { [ids.spotanims.spitProjectile]: { area: 0, landsAfter: spit.landTicks }, [ids.spotanims.rangedProjectile]: { style: "ranged" } },
    fromAfar: "ranged",
    pools: Object.entries(ids.locs).filter(([name]) => name.startsWith("whirlwind")).map(([, id]) => id),
    entrance: { object: "Cave entrance", tile: cave.outside, options: { private: "Enter" } },
    exit: { object: ids.locs.exit, option: "Exit" },
  };
}

module.exports = {
  get bossFight() { return bossFight(Common); },
  name: "ShellbaneGryphon",
  description: "The Shellbane gryphon: its private cave under the Great Conch, its attacks, knockback, spit and whirlwind specials, the kill, and Elder Nama's clue-step entry and Statistics scoreboard.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Common.init(api);
    Cave.attach(api);
    Combat.attach(api);
    Kills.attach(api);
    Nama.attachNama(api);
    Scoreboard.attachScoreboard(api);
    Achievements.attachCombatAchievements(api);
  },
};
