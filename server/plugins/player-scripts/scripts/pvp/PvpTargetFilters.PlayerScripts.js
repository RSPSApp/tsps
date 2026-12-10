"use strict";

const { server } = require("./Game.PlayerScripts");

// The wilderness level range is symmetric, so a player outside it is neither a target
// worth walking to nor a threat worth reacting to.
function isVisibleRealPlayer(sourcePlayer, candidate) {
  const S = server();
  return (
    candidate &&
    candidate !== sourcePlayer &&
    !S.isBot(candidate) &&
    S.online(candidate) &&
    S.hitpoints(candidate) > 0 &&
    S.instance(candidate) === S.instance(sourcePlayer) &&
    S.inLevelRange(sourcePlayer, candidate)
  );
}

module.exports = {
  isVisibleRealPlayer,
};
