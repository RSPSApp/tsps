"use strict";

/**
 * Rat Pits: entry rules, challenge requests, betting, match state, scoring/rewards and
 * cleanup. Units live in ./ratpits/.
 *
 * Sources: OSRS Wiki "Rat Pits", "Rat (Rat Pits)", "Cat", Transcript:Book (Ratpits),
 * Transcript:Kitten and the archived 2007 Knowledge Base "Rat Pits"; cache interfaces
 * 279-281 and NPC/object definitions. No live capture of the minigame exists in the
 * RSProx archive, so exact combat tuning and some unrecorded lines are marked in the
 * unit modules.
 */
const Common = require("./ratpits/Common.RatPits");
const Area = require("./ratpits/Area.RatPits");
const Challenge = require("./ratpits/Challenge.RatPits");

module.exports = {
  name: "RatPits",
  description: "Adds the Rat Pits cat-vs-rat minigame: four quest-gated pits, player challenges, betting, cat tactics, matches, rewards and cleanup.",
  members: true,
  register(api) {
    Common.init(api);
    Challenge.attach(api);
    const hooks = { onLeave: (player, logout) => Challenge.left(player, logout) };

    Area.attach(api, hooks);
    api.onCustomEvent("player:option-route", routeChallenge);
    api.onPlayerOption(handlePlayerOption);
    api.onPlayerLogout(({ player }) => Challenge.cancelFor(player));
    api.onPlayerDisconnect(({ player }) => Challenge.cancelFor(player));
  },
  _test: {
    Common,
    Challenge,
  },
};

function routeChallenge(event) {
  if (!event || event.handled || event.option !== Common.CHALLENGE_OPTION_SLOT) return;
  const { player, target } = event;
  if (!Common.playerPit(player)) return;
  event.handled = true;
  player.getMovementQueue().walkToEntity(target, () => Challenge.challenge(player, target));
}

function handlePlayerOption(event) {
  if (event.option !== Common.CHALLENGE_OPTION_SLOT || event.handled) return;
  const { player, target } = event;
  if (!Common.playerPit(player)) return;
  event.handled = true;
  Challenge.challenge(player, target);
}
