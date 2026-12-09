"use strict";

// Bot scripts for the minigames' bots: each asks its minigame what to do every turn and does it
// with clicks (scripts/minigames/Minigame.ScriptBots.js). The minigames log their own bots in on
// these (to fill a game), and any can be deployed from ::sbots, the agent MCP or the panel, which
// also show and stop the minigames' bots.

const { defineMinigameScript, assignTierKit, assignForcedKit } = require("./minigames/Minigame.ScriptBots");
const { pvpRuntime } = require("./pvp/PvpFight.ScriptBots");
const { server, data } = require("./pvp/Game.ScriptBots");

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** At login, before its first turn: the bot puts its kit on (as a PvP bot does). */
function gearUp({ player, state }) {
  if (state?.pvp) pvpRuntime().controller.ensureLoadout(player, state);
}

/** Soul Wars lets no food or potions in: its kit keeps neither (bandages are the arena's). */
function dropSupplies(player) {
  const S = server();
  const potion = (id) => /\(\d\)$/.test(data().item(id)?.name ?? "");
  S.inventory(player).forEach((item, slot) => {
    if (item && (data().isFood(item.id) || potion(item.id))) S.discardSlot(player, slot, item.amount);
  });
}

const TIERS = ["novice", "intermediate", "veteran"];

// Castle Wars' battlements crew keep the style of their post: a bow, or a barrage staff.
const CW_ROLE_KITS = {
  archer: { loadoutId: "edge_ranged_melee", archetypeId: "karils_venge_ags" },
  mage: { loadoutId: "deep_wild_hybrid", archetypeId: "ancients_hybrid" },
};

// Pest Control's landers: the kit tier and combat levels that board each (its minimum and up).
const LANDERS = {
  novice: { tier: "novice", band: { min: 40, max: 80 } },
  intermediate: { tier: "intermediate", band: { min: 70, max: 100 } },
  veteran: { tier: "veteran", band: { min: 100, max: 126 } },
};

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
  defineMinigameScript({
    id: "soul_wars",
    name: "Soul Wars",
    description:
      "Plays Soul Wars: joins a game from the waiting room, leaves its base through its barrier, and fights " +
      "enemies close by; else it hunts Forgotten Souls and charges the obelisk, holds the places its team " +
      "doesn't, or goes for the enemy avatar once it is weak. Heals with the arena's bandages.",
    game: "soul-wars",
    params: {
      tier: { type: "choice", label: "Kit tier", choices: ["any", ...TIERS], default: "any" },
    },
    prepare({ state, params }) {
      assignTierKit(state, { tier: params.tier === "any" ? pick(TIERS) : params.tier, excludeF2p: true });
    },
    enter(event) {
      gearUp(event);
      dropSupplies(event.player);
    },
  }),
  defineMinigameScript({
    id: "pest_control",
    name: "Pest Control",
    description:
      "Plays Pest Control from its lander: in a game it defends the Void Knight, takes its squad's portal " +
      "(spinners first) through its gate, or repairs the walls, as the game assigns. Kitted for its lander's level.",
    game: "pest-control",
    params: {
      lander: { type: "choice", label: "Lander", choices: Object.keys(LANDERS), default: "novice" },
    },
    prepare({ state, params }) {
      const lander = LANDERS[params.lander] ?? LANDERS.novice;
      assignTierKit(state, { tier: lander.tier, band: lander.band, excludeF2p: true });
    },
    enter: gearUp,
  }),
  defineMinigameScript({
    id: "castle_wars",
    name: "Castle Wars",
    description:
      "Plays Castle Wars in its role (attacker, flag runner, guard, doorman, archer, mage, catapult crew, or a practice " +
      "scorer or defender): the game assigns the role's route and fights, and the bot walks it and clicks what a " +
      "player would. The kit leaves the head and cape bare for the team's hood and cloak.",
    game: "castle-wars",
    params: {
      role: { type: "choice", label: "Role", choices: ["attacker", "flag", "guard", "doorman", "side-doorman", "archer", "mage", "catapult", "scorer", "defender"], default: "attacker" },
      tier: { type: "choice", label: "Kit tier", choices: ["any", ...TIERS], default: "any" },
      maxed: { type: "boolean", label: "Maxed (126) combat", default: false },
      index: { type: "number", label: "Build (which of the tier's)", default: 0, min: 0, max: 9999 },
    },
    prepare({ state, params }) {
      const slots = { emptySlots: ["cape", "head"] };
      const tier = params.maxed ? "veteran" : params.tier === "any" ? null : params.tier;
      // A tier pins the kit to its level band, in the style of the post; without one the battlements
      // crew draw their fixed archetypes and everyone else any kit.
      const style = params.role === "archer" ? "range" : params.role === "mage" || params.role === "defender" ? "magic" : null;
      const forced = tier ? null : CW_ROLE_KITS[params.role];
      if (forced) assignForcedKit(state, { ...forced, excludeF2p: true, ...slots });
      else assignTierKit(state, { tier: tier ?? pick(TIERS), index: params.index, style, excludeF2p: !tier, ...slots });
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
