/**
 * Yama (https://oldschool.runescape.wiki/w/Yama), from plugins/bosses/data/yama.json, as captured
 * at the bottom of the Chasm of Fire: the Voice of Yama, Yama's Domain (an instance of the
 * player's own), Yama on his throne with his contract, the fight's three phases with the Judge
 * of Yama between them, the loot, and his contracts. Each part lives in ./yama/.
 * Solo-only in tsps, and gated on A Kingdom Divided. See docs/yama.md.
 */
const Common = require("./yama/Common.Yama");
const Domain = require("./yama/Domain.Yama");
const Voice = require("./yama/Voice.Yama");
const Throne = require("./yama/Throne.Yama");
const Fight = require("./yama/Fight.Yama");
const Flares = require("./yama/Flares.Yama");
const Hazards = require("./yama/Hazards.Yama");
const Hits = require("./yama/Hits.Yama");
const Contracts = require("./yama/Contracts.Yama");
const Sigils = require("./yama/Sigils.Yama");
const CombatAchievements = require("./yama/CombatAchievements.Yama");
const Judge = require("./yama/Judge.Yama");
const Lockbox = require("./yama/Lockbox.Yama");
const Dossier = require("./yama/Dossier.Yama");
const Pizzas = require("./yama/Pizzas.Yama");

function describeEncounters({ npcIds }) {
  npcIds.add(Common.data.npcs.yama);
  npcIds.add(Common.data.npcs.judge);
}

module.exports = {
  name: "Yama",
  description: "Yama at the bottom of the Chasm of Fire: the Voice of Yama, a solo instance, the three-phase fight with the Judge of Yama, the loot, and his contracts.",
  members: true,
  register(api) {
    Common.init(api);
    Pizzas.attachPizzas(api);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Domain.attachDomain(api);
    Voice.attachVoice(api);
    Throne.attachThrone(api);
    Fight.attachFight(api);
    Flares.attachFlares(api);
    Hazards.attachHazards(api);
    Hits.attachHits(api);
    Contracts.attachContracts(api);
    Sigils.attachSigils(api);
    CombatAchievements.attachCombatAchievements(api);
    Judge.attachJudge(api);
    Lockbox.attachLockbox(api);
    Dossier.attachDossier(api);
    require("./yama/Commands.Yama")(api);
  },
};
