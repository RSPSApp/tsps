/**
 * The Grotesque Guardians (https://oldschool.runescape.wiki/w/Grotesque_Guardians), from
 * plugins/bosses/data/grotesque-guardians.json: the Slayer Tower roof with its key, bell and
 * exit, the four-phase fight with Dusk and Dawn, the kill, and the Leagues VI Echo encounter. Each
 * lives in ./grotesqueguardians/. Their finishing blow is the Slayer finishers' (data/slayer-finishers.json).
 */
const Banks = require("./Banks.Bosses");
const Common = require("./grotesqueguardians/Common.GrotesqueGuardians");
const Roof = require("./grotesqueguardians/Roof.GrotesqueGuardians");
const Retrieval = require("./grotesqueguardians/Retrieval.GrotesqueGuardians");
const Combat = require("./grotesqueguardians/Combat.GrotesqueGuardians");
const Kills = require("./grotesqueguardians/Kills.GrotesqueGuardians");
const CombatAchievements = require("./grotesqueguardians/CombatAchievements.GrotesqueGuardians");
const { STONE_BALL_TICKS } = Combat;
/** Beside the magical chest that keeps a death's items. */
const CHEST_SIDE = [3423, 3543, 2];

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
function bossFight() {
  const { npcs, seqs, spotanims, locs } = Common.ids;
  const { dusk, enrage, lightning, prison, rockfall, roof, spheres } = Common.data;
  const [minX, maxX, minY, maxY] = roof.floor;
  const [left, right, bottom, top] = roof.bounds;
  return {
    npc: npcs.duskPhase1,
    restingStyle: "melee",
    bank: Banks.CANIFIS,
    names: [npcs.duskPhase1, npcs.dawnPhase1],
    // What can be hurt in each phase, what hurts it and what it does; the other of the two takes nothing meanwhile.
    forms: {
      [npcs.dawnPhase1]: { style: "ranged", uses: "ranged" },
      [npcs.duskPhase2]: { style: "melee", uses: "melee" },
      [npcs.dawnPhase3]: { style: "ranged", uses: "ranged" },
      [npcs.duskPhase4]: { style: "melee", uses: "melee", repeats: true, last: true },
    },
    tramples: true,
    lair: { minX: left, maxX: right, minY: bottom, maxY: top, z: 0 },
    floor: { minX, maxX, minY, maxY, z: 0 },
    projectiles: {
      [spotanims.dawnRanged]: { style: "ranged" },
      [spotanims.stoneBall]: { area: 1, landsAfter: STONE_BALL_TICKS },
      [spotanims.explosion]: { style: "ranged" },
    },
    fallingGraphics: Object.fromEntries(rockfall.speeds.map(({ shadow, ticks }) => [spotanims[shadow], { area: 1, landsAfter: ticks }])),
    animations: {
      [seqs.duskSpecial]: { shape: "around", length: 1, landsAfter: dusk.explosion.warnTicks },
      // He grows a tile each way, onto whoever stands beside him.
      [seqs.duskEnrage]: { shape: "around", length: 1, landsAfter: enrage.grows - enrage.starts },
      [seqs.dawnFlyDown]: { keepMoving: lightning.ticks + lightning.warnTicks, landsAfter: 1 },
      [seqs.enragedSlash]: { style: "melee", landsAfter: 1 },
    },
    orbs: { [spotanims.sphere]: { landsAfter: spheres.ticks } },
    cage: { graphic: spotanims.enragedLightning, closesAfter: prison.escapeTicks },
    calledBy: { object: locs.bell[2], option: "Ring" },
    entrance: { object: "Roof Entrance", tile: roof.outside, options: { private: "Go-through" } },
    retrieval: { object: locs.chest, option: "Search", tile: CHEST_SIDE },
    exit: { object: locs.exit, option: "Quick-escape", tile: [...roof.arrive, 0] },
  };
}

function describeEncounters({ npcIds }) {
  for (const id of Object.values(Common.ids.npcs).flat()) npcIds.add(id);
}

module.exports = {
  bossFight,
  name: "GrotesqueGuardians",
  description: "Dusk and Dawn on the Slayer Tower roof: the key, bell and exit, the four-phase fight, the kill and the magical chest that keeps a death's items.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Common.init(api);
    Roof.attach(api);
    Retrieval.attach(api);
    Combat.attach(api);
    Kills.attach(api);
    CombatAchievements.attach(api);
    require("./grotesqueguardians/Echo.GrotesqueGuardians")(api);
    require("./grotesqueguardians/Commands.GrotesqueGuardians")(api);
  },
};
