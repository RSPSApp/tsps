/**
 * The Phantom Muspah (https://oldschool.runescape.wiki/w/Phantom_Muspah), from
 * plugins/bosses/data/phantom-muspah.json, as the Leagues V and Grid Master recordings show
 * (special-world, corroboration only: no normal-world recording of the boss exists;
 * docs/phantom-muspah.md, Sources): its lair past Secrets of the North (an instance of the player's
 * own), its five forms, spikes, Homing spikes, Lightning clouds, the
 * shockwave and prayer shield, corruption, and the loot. Each part lives in ./phantommuspah/.
 * Secrets of the North's Strange Creature is the same fight (StrangeCreature.PhantomMuspah).
 * See docs/phantom-muspah.md.
 */
const Common = require("./phantommuspah/Common.PhantomMuspah");
const Lair = require("./phantommuspah/Lair.PhantomMuspah");
const Fight = require("./phantommuspah/Fight.PhantomMuspah");
const Loot = require("./phantommuspah/Loot.PhantomMuspah");
const Scoreboard = require("./phantommuspah/Scoreboard.PhantomMuspah");
const CombatAchievements = require("./phantommuspah/CombatAchievements.PhantomMuspah");
const StrangeCreature = require("./phantommuspah/StrangeCreature.PhantomMuspah");

function describeEncounters({ npcIds }) {
  const { ranged, melee, shielded, final } = Common.data.npcs;
  for (const id of [ranged, melee, shielded, final]) npcIds.add(id);
}

const { bossFight } = require("./phantommuspah/Facts.PhantomMuspah");

module.exports = {
  bossFight,
  name: "PhantomMuspah",
  description: "The Phantom Muspah past Secrets of the North: a private lair, its five forms and spikes, lightning clouds, shockwave, corruption and loot.",
  members: true,
  register(api) {
    Common.init(api);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Lair.attachLair(api);
    Fight.attachFight(api);
    Loot.attachLoot(api);
    Scoreboard.attachScoreboard(api);
    CombatAchievements.attachCombatAchievements(api);
    StrangeCreature.attachStrangeCreature(api);
    require("./phantommuspah/Commands.PhantomMuspah")(api);
  },
};
