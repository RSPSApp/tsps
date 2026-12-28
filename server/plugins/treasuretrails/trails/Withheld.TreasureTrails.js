"use strict";

/**
 * The steps live keeps from some players. Every other step is given whether or not the player can do it
 * (docs/treasure-trails.md, Requirements); Mod Ash has named these two exceptions. They only decide which
 * step is given: one the player already holds stays.
 */
const WITHHELD = Object.freeze({
  // Easy, "Search the crates in Canifis.": "I think it's gated behind Priest in Peril" (16 January 2024,
  // https://twitter.com/JagexAsh/status/1747242619317477421; Wiki Treasure Trails/Guide/Cryptic clues/Easy).
  cluehelper_cryptic_easy_canafis_crate_0_54_54_53_41: (api, player) => !questComplete(api, player, "priest_in_peril"),
  // Medium, "Yawn in the centre of the Arceuus Library.": "that one is blocked for Iron players" (25 April 2019,
  // https://twitter.com/JagexAsh/status/1121328142336110592; Wiki Treasure Trails/Guide/Emote clues/Medium).
  cluehelper_emote_medium_22: isIronman,
});

function questComplete(api, player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Every kind of Ironman, a league character included. */
function isIronman(api, player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode !== "none";
}

/** Whether live keeps `step` from `player`; with no player to ask, it doesn't. */
function withheld(api, player, step) {
  const rule = WITHHELD[step?.key];
  return !!rule && !!player && !!api?.emitCustomEvent && rule(api, player);
}

module.exports = { withheld, WITHHELD };
