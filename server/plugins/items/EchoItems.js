"use strict";

/**
 * Shared by the Demonic Pacts echo items (Wiki: Demonic Pacts League/Echo bosses and echo
 * equipment). Some of them were echo items in earlier leagues too, with other effects (the Devil's
 * element and the crystal blessing in Raging Echoes): the effects in these plugins are the Demonic
 * Pacts versions for a Demonic Pacts character, and the Devil's element and crystal blessing also
 * have their Raging Echoes versions here (`inRagingEchoes`); the Devil's element's is also a Grid Master character's (`inGridMaster`),
 * the crystal blessing's is Raging Echoes only.
 */

/** The Demonic Pacts league type (data/leagues.json, cache enum 2670). */
const DEMONIC_PACTS = 6;

/** Whether `player` is a Demonic Pacts league character (LeagueMode's `league:profile`). */
function inDemonicPacts(api, player) {
  if (!player?.isPlayer?.()) return false;
  const query = { player, league: null };
  api.emitCustomEvent("league:profile", query);
  return Number(query.league) === DEMONIC_PACTS;
}

/** The Raging Echoes league type: the same items as Demonic Pacts', some with the older effects. */
const RAGING_ECHOES = 5;

/** Whether `player` is a Raging Echoes league character (LeagueMode's `league:profile`). */
function inRagingEchoes(api, player) {
  if (!player?.isPlayer?.()) return false;
  const query = { player, league: null };
  api.emitCustomEvent("league:profile", query);
  return Number(query.league) === RAGING_ECHOES;
}

/** Whether `player` is a Grid Master character (`gridmaster:is-playing`). */
function inGridMaster(api, player) {
  if (!player?.isPlayer?.()) return false;
  const query = { player, playing: false };
  api.emitCustomEvent("gridmaster:is-playing", query);
  return query.playing === true;
}

module.exports = { DEMONIC_PACTS, RAGING_ECHOES, inDemonicPacts, inRagingEchoes, inGridMaster };
