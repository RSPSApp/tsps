/**
 * Last Man Standing (https://oldschool.runescape.wiki/w/Last_Man_Standing): Casual, Competitive and
 * High Stakes, built from an rsprox recording of eight competitive games and a win
 * (plugins/minigames/data/last-man-standing.json, docs/last-man-standing.md). The units are in
 * ./lms/:
 * - Profile: the saved figures (introduction, rank, wins, kills, games, load-outs, coffer);
 * - Stash: the player's own belongings and stats, kept while they play;
 * - Snapshot: a save taken while they play holds their own character;
 * - Items: the game's copies of real items behave as those items (specials, ranged, ammunition);
 * - Loadouts: the builds, Lisa's supply chest (646) and the settings (476);
 * - Lobby: Lisa, the three waiting areas, the queues, the overlay and the scoreboard;
 * - Coffer: the coffer, High Stakes fees and the reward chest's winnings;
 * - Match: the arena copy, the countdown, the overlay, deaths, the win, rank and points;
 * - Fog: the safe zone, its markers and the fog's damage;
 * - Loot: keys, chests, crates and the drops of the fallen;
 * - Rewards: Justine's shop (645);
 * Bots play it as players do: the last_man_standing bot script (plugins/bots) and its fill rule.
 */
const { shutRemoteSupplies, PRESETS_AND_RARES } = require("../interface/RemoteSupplies");
const Common = require("./lms/Common.LastManStanding");
const Visits = require("./lms/Visits.LastManStanding");
const Profile = require("./lms/Profile.LastManStanding");
const Stash = require("./lms/Stash.LastManStanding");
const Snapshot = require("./lms/Snapshot.LastManStanding");
const Items = require("./lms/Items.LastManStanding");
const Loadouts = require("./lms/Loadouts.LastManStanding");
const Lobby = require("./lms/Lobby.LastManStanding");
const Coffer = require("./lms/Coffer.LastManStanding");
const Match = require("./lms/Match.LastManStanding");
const Fog = require("./lms/Fog.LastManStanding");
const Loot = require("./lms/Loot.LastManStanding");
const Rewards = require("./lms/Rewards.LastManStanding");

module.exports = {
  name: "LastManStanding",
  description: "Adds Last Man Standing in Casual, Competitive and High Stakes modes, with ranks, load-outs, stashed belongings and Lisa's supply chest.",
  config: {
    "LastManStanding:minPlayers": {
      type: "number", label: "Players needed to start", defaultText: "The mode's own minimum (24 for the competitive modes)", integer: true, min: 1,
      help: "Lowest number of players a game needs. Cannot go above the mode's own minimum.",
    },
    "LastManStanding:highStakes": {
      type: "boolean", label: "High Stakes mode", default: false,
      help: "Opens the High Stakes mode, which costs 500,000 from the coffer to start. Closed when off.",
    },
  },
  register(api) {
    Common.init(api);
    Visits.attach(api);
    Profile.attachProfile(api);
    Stash.attachStash(api);
    shutRemoteSupplies(api, (player) => Boolean(Stash.stashed(player)), PRESETS_AND_RARES); // they play with lent things
    Snapshot.attachSnapshot(api);
    Items.attachItems(api);
    Loadouts.attachLoadouts(api);
    Lobby.attachLobby(api);
    Coffer.attachCoffer(api);
    Match.attachMatch(api);
    Fog.attachFog(api);
    Loot.attachLoot(api);
    Rewards.attachRewards(api);
  },
};
