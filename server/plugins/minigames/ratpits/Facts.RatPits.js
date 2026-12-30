"use strict";

/** What a player knows of the Rat Pits, for sdk.data.server.bossFight("Rat Pits"): the pit under Keldagrim, whose cats never grow out of it or turn lazy, how one is challenged there, and the screens of a match. */

const Common = require("./Common.RatPits");
const { catStages } = require("../../npcs/pets/CatStages.Pets");

const PIT = "keldagrim";

function bossFight(core) {
  Common.init({ core });
  const { betting, confirm, scores, bettingComponents, confirmComponents, scoresComponents } = Common.cacheIds();
  const pit = Common.pitByKey(PIT);
  const stages = catStages(core);
  return {
    npc: "Rat Pits",
    pit: pit.name,
    room: pit.boundary,
    /** At the foot of the second stairs. */
    start: [1943, 4705, 0],
    cats: pit.requiredStages.flatMap((stage) => stages[stage].items),
    winsAt: pit.targetKills,
    challenge: { slot: Common.CHALLENGE_OPTION_SLOT, accept: Common.MESSAGES.accept },
    /** What a cat can be told by one who understands it: this one fights, but runs before it dies. */
    tactic: Common.STRATEGIES.steady.option,
    bet: { least: Common.MIN_BET, most: Common.MAX_BET, step: Common.BET_STEP },
    betting: { group: betting, own: bettingComponents.p1Bet, theirs: bettingComponents.p2Bet, raise: bettingComponents.betInc, lower: bettingComponents.betDec, accept: bettingComponents.accept, decline: bettingComponents.decline },
    confirm: { group: confirm, yes: confirmComponents.yes },
    match: { group: scores, own: scoresComponents.p1Score, theirs: scoresComponents.p2Score, ticks: Common.MATCH_TICKS },
    results: { won: "Well done cat, you won!", lost: "Agh! I can't believe I lost!", draw: Common.MESSAGES.draw },
  };
}

module.exports = { bossFight };
