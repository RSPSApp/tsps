/**
 * Treasure Seeker (https://oldschool.runescape.wiki/w/Treasure_Seeker_(Trailblazer_League_2020)),
 * Trailblazer League (2020)'s tier 4 clue relic: the shared clue perks of Reloaded's version
 * (Clues.LeagueRelics) at this league's numbers, a clue scroll from a clue-dropping NPC at least 1 in 20
 * and the clue vessels 10 times as common. No bonus casket, no impling-jar clue chance and no maximum casket rolls (Reloaded's own; `implingJars` / `maxCasketRolls` are off in the data). Its "all un-started clues are stackable
 * as scroll boxes" answers `treasure-trails:scroll-boxes` (the later leagues give that as a tier passive).
 */
const Common = require("./Common.LeagueRelics");
const attachClues = require("./Clues.LeagueRelics");

module.exports = function attach(api) {
  const effect = Common.data.effects.treasureSeeker2020;
  attachClues(api, effect);
  api.onCustomEvent("treasure-trails:scroll-boxes", (request) => {
    if (!Common.effectActive(request.player, effect)) return;
    request.unlocked = true;
    request.capacity = Number.POSITIVE_INFINITY;
  });
};
