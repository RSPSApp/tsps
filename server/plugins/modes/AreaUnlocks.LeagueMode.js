/**
 * League areas (https://oldschool.runescape.wiki/w/Trailblazer_Reloaded_League/Areas,
 * https://oldschool.runescape.wiki/w/Raging_Echoes_League/Areas): a league character starts in
 * Misthalin and Karamja and unlocks up to three more areas as its completed tasks reach the
 * league's thresholds, through the cache's own area interface. Locked areas keep the character
 * out (walking, teleports, respawns) at the granularity of the map squares the data assigns them
 * (data/league-areas.json); Slayer masters leave out tasks in locked areas. Other plugins ask
 * `league:areas` { player } and `league:area-at` { x, y } (docs/leagues.md). A character whose
 * starting areas include Varlamore has visited it at creation: the `varlamore_visited` varbit the
 * fairy rings and charter ships gate on is set (saved, since varbits are not) and sent again at
 * every league login. A league whose data names a `house` (Demonic Pacts' Aldarin) answers Construction's
 * `construction:starter-house` with it, the town its characters' bought starter house is in.
 */
const Common = require("./leagueareas/Common.LeagueAreaUnlocks");

module.exports = {
  register(api) {
    Common.init(api);
    api.persistAttribute(Common.VISITED_ATTRIBUTE, 0);
    api.onCustomEvent("league:login", Common.leagueLogin);
    api.onCustomEvent("construction:starter-house", Common.starterHouse);
    require("./leagueareas/Unlock.LeagueAreaUnlocks")(api);
    require("./leagueareas/Interface.LeagueAreaUnlocks")(api);
    require("./leagueareas/Enforcement.LeagueAreaUnlocks")(api);
    require("./leagueareas/Commands.LeagueAreaUnlocks")(api);
    require("./leagueareas/HomeTeleport.LeagueAreaUnlocks")(api);
    require("./leagueareas/YamaLair.LeagueAreaUnlocks")(api);
    require("./leagueareas/YamaExit.LeagueAreaUnlocks")(api);
    require("./leagueareas/YamaStones.LeagueAreaUnlocks")(api);
    require("./leagueareas/Waystones.LeagueAreaUnlocks")(api);
    require("./leagueareas/Slayer.LeagueAreaUnlocks")(api);
  },
};
