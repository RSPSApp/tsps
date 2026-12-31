"use strict";

/** What a player knows of the PvP Arena's ranked duels (the Emir's Arena, its side panel, the staging area, the lines at the end), for sdk.data.server.bossFight("PvP Arena"). */

const { ranked, messages } = require("../data/pvp-arena.json");

/** A line's words up to its first value, without colours. */
const opening = (line) => line.replace(/<[^>]+>/g, "").split("{")[0].trim();

const bossFight = {
  npc: "PvP Arena",
  // Recruiting works only here.
  grounds: [3326, 3197, 3383, 3295],
  outside: ranked.staging.out.slice(0, 2),
  panel: { open: "grouping:pvp_arena", find: "pvp_arena_sidepanel:right", signUp: "pvp_arena_sidepanel:left", group: messages.groupDuels },
  steps: Object.keys(ranked.staging.landings),
  staging: { chest: "pvpa_stagingarea_supplies_chest", ready: "pvp_arena_stagingarea_supplies:top" },
  ways: { winner: "pvpa_battlearea_trapdoor", loser: "pvpa_battlearea_spectatorportal" },
  entered: opening(messages.participation.replace("{label}", "Ranked")),
  begun: opening(messages.begun),
  ending: { won: opening(messages.rankedWon), lost: opening(messages.rankedLost), drawn: messages.over },
};

module.exports = { bossFight };
