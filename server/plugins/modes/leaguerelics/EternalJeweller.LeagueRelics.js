/**
 * Eternal Jeweller (https://oldschool.runescape.wiki/w/Eternal_Jeweller), Trailblazer League (2020)'s
 * tier 2 relic: it grants a ring of dueling, ring of returning, ring of wealth, games necklace, skills
 * necklace and necklace of passage at a bank (the data's `grants`), and those and several other
 * teleport items no longer use charges. The Jewellery plugin asks "jewellery:use-charge" before it
 * spends one; here the pieces the Wiki lists answer free. Not here: the master scroll book (not a
 * Jewellery piece in this server).
 */
const Common = require("./Common.LeagueRelics");

module.exports = function attach(api) {
  const effect = Common.data.effects.eternalJeweller;
  api.onCustomEvent("jewellery:use-charge", (use) => {
    if (effect.pieces.includes(use.key) && Common.effectActive(use.player, effect)) use.free = true;
  });
};
