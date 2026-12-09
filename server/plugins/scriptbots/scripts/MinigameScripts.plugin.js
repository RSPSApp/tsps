"use strict";

// Bot scripts for the minigames' bots: each asks its minigame what to do every turn and does it
// with clicks (scripts/minigames/Minigame.ScriptBots.js). The minigames log their own bots in on
// these (to fill a game), and any can be deployed from ::sbots, the agent MCP or the panel, which
// also show and stop the minigames' bots.

const { defineMinigameScript, assignTierKit } = require("./minigames/Minigame.ScriptBots");
const { pvpRuntime } = require("./pvp/PvpFight.ScriptBots");

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** At login, before its first turn: the bot puts its kit on (as a PvP bot does). */
function gearUp({ player, state }) {
  if (state?.pvp) pvpRuntime().controller.ensureLoadout(player, state);
}

// Bounty Hunter's combat bands (the levels the crater matches) and the tier each builds from.
const BH_BANDS = { "32-80": "novice", "81-100": "intermediate", "101-110": "veteran", "111-120": "veteran", "121-126": "veteran" };

const scripts = [
  defineMinigameScript({
    id: "last_man_standing",
    name: "Last Man Standing",
    description:
      "Plays Last Man Standing: waits in its mode's waiting area, then fights the nearest free survivor, " +
      "keeps out of the fog and wears what its keys find. The game fills its waiting areas with these.",
    game: "last-man-standing",
    params: {
      mode: { type: "choice", label: "Mode", choices: ["casual", "competitive", "highstakes"], default: "competitive" },
    },
  }),
  defineMinigameScript({
    id: "bounty_hunter",
    name: "Bounty Hunter",
    description:
      "Plays Bounty Hunter in the crater: hunts its assigned target (or goes rogue on the nearest free player), " +
      "fights on the PvP engine, and may leave through a gate when out of food. Kitted for its combat band and style.",
    game: "bounty-hunter",
    params: {
      band: { type: "choice", label: "Combat band", choices: ["any", ...Object.keys(BH_BANDS)], default: "any" },
      style: { type: "choice", label: "Style", choices: ["any", "melee", "range", "hybrid"], default: "any" },
      profile: { type: "choice", label: "Skill", choices: ["tier", "elite"], default: "tier" },
      index: { type: "number", label: "Build (which of the band's)", default: 0, min: 0, max: 999 },
    },
    prepare({ state, params }) {
      const band = params.band === "any" ? pick(Object.keys(BH_BANDS)) : params.band;
      const [min, max] = band.split("-").map(Number);
      assignTierKit(state, {
        tier: BH_BANDS[band], band: { min, max }, build: params.style === "any" ? null : params.style,
        profileId: params.profile === "elite" ? "elite" : null, index: params.index, excludeF2p: true,
      });
    },
    enter: gearUp,
  }),
];

function registerScripts(event) {
  for (const script of scripts) event.register(script);
}

module.exports = {
  name: "MinigameScripts",
  description: "Bot scripts that play the minigames (Last Man Standing, Bounty Hunter, Castle Wars, Soul Wars, Pest Control).",
  scripts,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScripts);
  },
};
