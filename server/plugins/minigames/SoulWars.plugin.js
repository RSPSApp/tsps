/**
 * Soul Wars (https://oldschool.runescape.wiki/w/Soul_Wars), built from rsprox recordings
 * (plugins/minigames/data/soul-wars.json). The units are in ./soulwars/:
 * - Lobby: the portals, the waiting area, the queue and countdown;
 * - Match: the instanced arena, teams, HUD, time, the end and Zeal;
 * - Death: graveyards, ghosts, barriers and who may fight whom;
 * - Avatars: strength, defeats and returns;
 * - Control: the obelisk and graveyards changing hands;
 * - Souls: Forgotten Souls, wolves, fragments and the obelisk;
 * - Supplies: the tables, potions, bandages, bones and the activity bar;
 * - Barricades: the item's Set-up, the attackable barricade and the team cap;
 * - Rewards: the Nomad's Zeal shop (experience, imbues and the other rewards);
 * - Tutorial: the Nomad's demonstration, needed before a first game;
 * - Scoreboard: the lobby scoreboard's personal and global statistics.
 * Bots play it as players do: the soul_wars bot script (plugins/bots) and its fill rule.
 */
const Common = require("./soulwars/Common.SoulWars");
const Lobby = require("./soulwars/Lobby.SoulWars");
const Match = require("./soulwars/Match.SoulWars");
const Death = require("./soulwars/Death.SoulWars");
const Avatars = require("./soulwars/Avatars.SoulWars");
const Control = require("./soulwars/Control.SoulWars");
const Souls = require("./soulwars/Souls.SoulWars");
const Supplies = require("./soulwars/Supplies.SoulWars");
const Barricades = require("./soulwars/Barricades.SoulWars");
const Stats = require("./soulwars/Stats.SoulWars");
const Rewards = require("./soulwars/Rewards.SoulWars");
const Tutorial = require("./soulwars/Tutorial.SoulWars");
const Scoreboard = require("./soulwars/Scoreboard.SoulWars");

/** Playable opponents from the same tables that start each encounter. */
function describeEncounters({ npcIds }) {
  for (const avatar of Object.values(Common.data.avatars)) npcIds.add(avatar.npc);
  for (const creature of Object.values(Common.data.creatures)) for (const id of creature.npcs) npcIds.add(id);
}

// Wiki (Imp-in-a-box): the imp refuses to bank during Soul Wars.
function refuseImpBank(event) {
  if (event.source !== "imp-in-a-box" || !Match.gameOf(event.player)) return;
  event.player.sendMessage("Sorry, guv'nor, I seem to 'ave caught meself; I can't do nuffink right now.");
  event.allow = false;
}

module.exports = {
  name: "Soul Wars",
  description: "Adds Soul Wars: the lobby and queue, the instanced arena, team avatars, graveyards, souls and fragments, and the obelisk.",
  config: {
    "SoulWars:minPlayers": {
      // The world has 2048 usable player slots; the lobby also reads its capacity at runtime.
      type: "number", label: "Players needed to start", defaultText: "20, as on the Wiki", integer: true, min: 2, max: 2048,
      help: "Lowest number of players a game needs. Never under 2, since both teams need a player.",
    },
  },
  members: true,
  register(api) {
    api.onCanBank(refuseImpBank);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Common.init(api);
    Stats.attachStats(api);
    Lobby.attachLobby(api);
    Match.attachMatch(api);
    Death.attachDeath(api);
    Avatars.attachAvatars(api);
    Control.attachControl(api);
    Souls.attachSouls(api);
    Supplies.attachSupplies(api);
    Barricades.attachBarricades(api);
    Rewards.attachRewards(api);
    Tutorial.attachTutorial(api);
    Scoreboard.attachScoreboard(api);
  },
};
