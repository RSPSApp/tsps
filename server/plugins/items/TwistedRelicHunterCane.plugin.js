"use strict";

/**
 * Twisted cane (https://oldschool.runescape.wiki/w/Twisted_cane): its worn option "Twisted Relic Emote"
 * (cache param 451) plays the Twisted League relic unlock emote, but only with the full Twisted relic hunter
 * (t3) outfit worn.
 *
 * Live (rsprox_transcripts/229/00688.txt, normal world 367, flags 1): at tick 3438 the cane is worn without the
 * rest of the set, and the worn option (IF_BUTTON2 on wornitems:slot3) only sends the game message below, with no
 * animation. The same recording's Raging echoes cane plays human_relic_unlock (8524) with its league's relic
 * spotanim from the same option at tick 4220; no capture of the Twisted emote itself exists, so the full-set
 * path uses that animation with the cache's league_twisted_relic_unlock_spot.
 */

const NOT_WEARING_SET = "You must be wearing the full set of Twisted Relic hunter (T3) to use this emote.";
const SET_NAMES = [
  "twisted_relic_hunter_hat_t3",
  "twisted_relic_hunter_top_t3",
  "twisted_relic_hunter_legs_t3",
  "twisted_relic_hunter_boots_t3",
];
const SEQUENCE = 8524; // human_relic_unlock
const SPOTANIM = "league_twisted_relic_unlock_spot";

let core;

function wearsFullSet(player) {
  const worn = new Set(player.getEquipment().getItems().map((item) => item?.getId?.() ?? -1));
  return SET_NAMES.every((name) => worn.has(core.CacheDefinitions.getObjId(name)));
}

function relicEmote({ player }) {
  if (!wearsFullSet(player)) {
    player.sendMessage(NOT_WEARING_SET);
    return true;
  }
  const { Animation, Graphic } = core;
  player.getMovementQueue().reset();
  player.performAnimation(new Animation(SEQUENCE));
  const spotanim = core.CacheDefinitions.getSpotanimId(SPOTANIM);
  if (spotanim !== null && spotanim !== undefined) player.performGraphic(new Graphic(spotanim));
  return true;
}

module.exports = {
  name: "TwistedRelicHunterCane",
  description: "The worn Twisted cane's Twisted Relic Emote: refused with the live message unless the full Twisted relic hunter (t3) outfit is worn.",
  members: true,
  _test: { relicEmote, NOT_WEARING_SET },
  register(api) {
    core = api.core;
    api.onItemAction("Twisted cane", { "Twisted Relic Emote": relicEmote });
  },
};
