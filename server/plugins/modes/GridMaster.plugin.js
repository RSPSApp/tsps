/**
 * Grid Master (OSRS, 15 October - 12 November 2025; docs/gridmaster.md): a temporary mode played
 * on a character of its own, with a 7x7 grid of tasks whose tiles, rows and columns each pay a
 * reward. On a world whose plugin config says `"GridMaster:enabled": true`, every login is the
 * account's Grid Master character. Units:
 *  - Data: the grid and its rewards, from the cache
 *  - Common: the mode's data file and who is playing it
 *  - Account: login, a new character's start, Ironman, rates
 *  - Grid: tile progress, the client's variables, the grid interface and reward claims
 *  - Rates: Slayer points, minigame points and boosted drops
 *  - Rewards: all diaries, all combat achievements and the Event lamps
 *  - Perks: the perks that are no league relic's
 *  - Scrolls: the three skill scrolls
 *  - Items: reward items' effects
 *  - Weapons: the Thunder khopesh, the dogsword and the Sunlight spear
 *  - Sage: the tutor who hands lost items back
 *  - Swarm: the first lesser demon of the Wizards' Tower calls its brethren
 * A world without the config loads nothing of it.
 */
const Common = require("./gridmaster/Common.GridMaster");

/** The mode and what it is built on: the league relics and task engine, diaries and item storage. */
const FREE_WORLD_PLUGINS = ["GridMaster", "LeagueMode", "AchievementDiaries", "StorageItems"];

module.exports = {
  name: "GridMaster",
  description: "Grid Master: its own character, the 7x7 task grid, tile and line rewards and the mode's rates.",
  config: {
    "GridMaster:enabled": {
      type: "boolean", label: "Grid Master world", default: false,
      help: "Runs this world as Grid Master: every login is the account's Grid Master character, kept apart from its other saves. Restart to change.",
    },
  },
  members: true,
  // Free-to-play players may play it too, on free worlds, as far as free content reaches (Wiki:
  // the middle column, three more tiles and the 1,500 total level).
  freeWorldPlugins: (getPluginConfig) => (getPluginConfig("GridMaster:enabled", false) === true ? FREE_WORLD_PLUGINS : []),
  register(api) {
    if (!Common.init(api)) return;
    require("./gridmaster/Account.GridMaster")(api);
    require("./gridmaster/Grid.GridMaster")(api);
    require("./gridmaster/Rates.GridMaster")(api);
    require("./gridmaster/Rewards.GridMaster")(api);
    require("./gridmaster/Perks.GridMaster")(api);
    require("./gridmaster/Scrolls.GridMaster")(api);
    require("./gridmaster/Items.GridMaster")(api);
    require("./gridmaster/Weapons.GridMaster")(api);
    require("./gridmaster/Sage.GridMaster")(api);
    require("./gridmaster/Swarm.GridMaster")(api);
  },
};
