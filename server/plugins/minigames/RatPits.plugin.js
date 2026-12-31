"use strict";

/**
 * Rat Pits: entry rules, challenge requests, betting, match state, scoring/rewards and
 * cleanup. Units live in ./ratpits/.
 *
 * Sources: OSRS Wiki "Rat Pits", "Rat (Rat Pits)", "Cat", Transcript:Book (Ratpits),
 * Transcript:Kitten and the archived 2007 Knowledge Base "Rat Pits"; cache interfaces
 * 279-281 and NPC/object definitions. No live capture of the minigame exists in the
 * RSProx archive, so exact combat tuning and some unrecorded lines are marked in the
 * unit modules.
 */
const { loadTranscripts } = require("../quests/QuestRuntime");
const Common = require("./ratpits/Common.RatPits");
const Area = require("./ratpits/Area.RatPits");
const Challenge = require("./ratpits/Challenge.RatPits");
const Match = require("./ratpits/Match.RatPits");
const Rewards = require("./ratpits/Rewards.RatPits");

module.exports = {
  name: "RatPits",
  description: "Adds the Rat Pits cat-vs-rat minigame: four quest-gated pits, player challenges, betting, cat tactics, matches, rewards and cleanup.",
  members: true,
  register(api) {
    attach(api);
    api.persistAttribute(GAMERS_HEARD_ATTRIBUTE, "");
    api.onNpcDialogueVariant(gamerVariant);
    api.onCustomEvent("npc-dialogue:action", gamerContinuation);
    api.onCustomEvent("npc-dialogue:line", gamerHeard);
    api.onNpcDialogueCondition(pitCondition);
    api.onCustomEvent("player:option-route", routeChallenge);
    api.onPlayerOption(handlePlayerOption);
    api.onPlayerLogout(disconnect);
    api.onPlayerDisconnect(disconnect);
    api.onPlayerDeath(death);
    api.onServerShutdown(shutdown);
  },
  _test: {
    Common,
    Challenge,
    Match,
    Rewards,
    Combat: require("./ratpits/Combat.RatPits"),
    Betting: require("./ratpits/Betting.RatPits"),
  },
};

let apiRef = null;

function attach(api) {
  apiRef = api;
  Common.init(api);
  Challenge.attach(api);
  Match.attach(api);
  Rewards.attach(api);
  Area.attach(api, { onLeave: leave });
}

function leave(player, logout) {
  Challenge.left(player, logout);
  Match.cancelForPlayer(player, true);
  Rewards.closeBoard(player);
}

function disconnect({ player }) {
  leave(player, true);
}

function death({ player }) {
  leave(player, false);
}

function shutdown() {
  Challenge.cancelAll();
  Match.cancelAll(false, true);
  Rewards.closeAll();
}

const GAMERS_HEARD_ATTRIBUTE = "ratpits:gamers-heard";
const GAMER_AFTER_VARIANT = "standard-dialogue-after-the-specific-gamer-s-dialogue";

/**
 * Each gamer's first Talk-to is their own appearance's tale (Wiki: Gamer tabs
 * Feather, Green, Grey, Leather, Pink, Rich, Shirtless by NPC id; 1012 is the
 * unused form). Every later one asks how the pits work instead. A gamer is
 * only recorded as heard once their tale has been delivered to the end, so
 * closing the talk early replays it next time.
 */
const GAMER_APPEARANCES = new Map([
  [1011, "standard-dialogue-man-with-top-hat"],
  [1014, "standard-dialogue-man-with-feathered-hat"],
  [1015, "standard-dialogue-woman-in-green"],
  [1016, "standard-dialogue-woman-in-grey"],
  [1017, "standard-dialogue-woman-with-pink-beret"],
  [1018, "standard-dialogue-man-in-leather-body"],
  [1019, "standard-dialogue-shirtless-man"],
]);
const GAMER_TALE_END = "I think I should leave him alone";

function gamerHeardList(player) {
  return String(player?.getAttribute(GAMERS_HEARD_ATTRIBUTE) ?? "").split(",").filter(Boolean);
}

function gamerVariant({ player, npcId }) {
  if (!player || !GAMER_APPEARANCES.has(npcId)) return null;
  if (gamerHeardList(player).includes(String(npcId))) return GAMER_AFTER_VARIANT;
  return { page: "Gamer", variant: GAMER_APPEARANCES.get(npcId) };
}

/** The non-leather appearances end with "(Regular gamer dialogue)": the pit explanation follows
 * (the leather-body man's dead-cat story is his alone; the Wiki transcripts separate them). */
function gamerContinuation(event) {
  if (String(event.step?.text ?? "").trim() !== "(Regular gamer dialogue)") return;
  const rules = loadTranscripts(apiRef)?.["Gamer"]?.variants?.[GAMER_AFTER_VARIANT];
  if (!rules) return;
  event.steps = rules;
  event.handled = true;
}

function markGamerHeard(player, npcId) {
  const heard = gamerHeardList(player);
  if (!heard.includes(String(npcId))) {
    player.setAttribute(GAMERS_HEARD_ATTRIBUTE, [...heard, String(npcId)].join(","));
  }
}

/**
 * A gamer counts as heard only once their talk is delivered: the leather story
 * at its closing aside, the other appearances at the transition into the pit
 * rules. Line events fire while the chain is built, so marking rides the
 * request's `before` callback, which runs as the line is delivered.
 */
function gamerHeard(event) {
  const npcId = event.npcId ?? event.playing?.npcId;
  if (!event.player || !GAMER_APPEARANCES.has(npcId)) return;
  const text = String(event.text ?? "");
  const delivered = text.includes(GAMER_TALE_END) || text === "So how do these rat pits work?";
  if (!delivered || gamerHeardList(event.player).includes(String(npcId))) return;
  const prior = event.before;
  event.before = () => {
    prior?.();
    markGamerHeard(event.player, npcId);
  };
}

/** The after-specific talk's pit branches, by the pit the player stands in. */
function pitCondition({ player, text }) {
  const match = /^If in the (.+) rat pit:$/.exec(String(text ?? ""));
  const pit = match && Common.PITS.find((entry) => entry.name === match[1]);
  if (!pit || !player) return null;
  return Common.playerPit(player)?.key === pit.key;
}

function routeChallenge(event) {
  if (!event || event.handled || event.option !== Common.CHALLENGE_OPTION_SLOT) return;
  const { player, target } = event;
  if (!Common.playerPit(player)) return;
  event.handled = true;
  player.getMovementQueue().walkToEntity(target, () => Challenge.challenge(player, target));
}

function handlePlayerOption(event) {
  if (event.option !== Common.CHALLENGE_OPTION_SLOT || event.handled) return;
  const { player, target } = event;
  if (!Common.playerPit(player)) return;
  event.handled = true;
  Challenge.challenge(player, target);
}
