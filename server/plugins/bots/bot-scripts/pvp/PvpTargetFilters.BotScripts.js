"use strict";

const { server } = require("./Game.BotScripts");
const Briefing = require("../Briefing.BotScripts");

// The wilderness level range is symmetric, so a player outside it is neither a target
// worth walking to nor a threat worth reacting to.
function isVisibleRealPlayer(sourcePlayer, candidate) {
  const S = server();
  return (
    candidate &&
    candidate !== sourcePlayer &&
    !Briefing.isBot(S, candidate) &&
    S.online(candidate) &&
    S.healthRatio(candidate) > 0 &&
    Briefing.instance(S, candidate) === Briefing.instance(S, sourcePlayer) &&
    S.inLevelRange(sourcePlayer, candidate)
  );
}

module.exports = {
  isVisibleRealPlayer,
};
