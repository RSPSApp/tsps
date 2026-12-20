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
    S.client.read.online(candidate) &&
    S.client.read.healthRatio(candidate) > 0 &&
    Briefing.instance(S, candidate) === Briefing.instance(S, sourcePlayer) &&
    S.client.queries.inLevelRange(sourcePlayer, candidate)
  );
}

module.exports = {
  isVisibleRealPlayer,
};
