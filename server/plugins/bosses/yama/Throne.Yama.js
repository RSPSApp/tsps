/**
 * Yama on his throne (the throne NPC, Yama while yama_throne_state is 0), as captured and from the
 * Wiki transcript:
 * - Talk-to: the first meeting (questions, then the contract), "after backing out" while the
 *   contract is unsigned, then the greeting that follows the last fight's result, or the usual
 *   "Have you come to challenge me?";
 * - Challenge: before a signature, Yama asks for one first; after it, the fight starts at once, after a line about how the
 *   last fight ended now and then (a tick later then);
 * - "Yes. Let's do this." starts it from the chat.
 * The contract counts as offered once Yama says "Sign right here.", signed once he answers the
 * second "Yes." ("Excellent... Challenge me when you are ready").
 */
const Common = require("./Common.Yama");
const Domain = require("./Domain.Yama");
const Fight = require("./Fight.Yama");
const Records = require("./Records.Yama");

const VARIANTS = {
  first: "standard-dialogue-first-time",
  backedOut: "standard-dialogue-after-backing-out-from-signing-the-contract",
  challengeUnsigned: "standard-dialogue-using-the-right-click-challenge-option-before-being-presented-with-the-contract",
  afterwards: "standard-dialogue-afterwards",
  victorious: "standard-dialogue-after-battle-victorious",
  defeated: "standard-dialogue-after-battle-defeated",
  escaped: "standard-dialogue-after-battle-having-escaped-midfight",
};
const OFFER_LINE = "Sign right here.";
const SIGNED_LINE = "Excellent... Challenge me when you are ready";
const FIGHT_OPTION = "Yes. Let's do this.";
const FIGHT_ACTION = "Yama snaps his fingers and teleports off his throne.";
const HISCORES_ACTION = "open_interface";
const HISCORES_TARGET = "Yama hiscores";
/** yama_scoreboard (cache): the numbers are plain text the server fills (components 9/11/13 personal, 15/17/19 global). */
const HISCORES_INTERFACE = 913;
const HISCORES_COMPONENT = { personalKills: 9, personalDeaths: 11, personalBest: 13, globalKills: 15, globalDeaths: 17, globalBest: 19 };
/** The quest's key as the quest plugin spells it. */
const ICTHLARINS_LITTLE_HELPER = "ictlharins_little_helper";

const isThrone = (npcId) => npcId === Common.data.npcs.throne || npcId === Common.data.npcs.throneYama;
const signed = (player) => player.getAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE) === true;

function throneVariant({ player, npcId }) {
  if (!isThrone(npcId) || !Domain.sessionOf(player)) return null;
  if (!signed(player)) {
    return player.getAttribute(Common.CONTRACT_OFFERED_ATTRIBUTE) === true ? VARIANTS.backedOut : VARIANTS.first;
  }
  const result = player.getAttribute(Common.LAST_RESULT_ATTRIBUTE);
  if (result) {
    // Said once, the next time he is spoken to.
    player.setAttribute(Common.LAST_RESULT_ATTRIBUTE, null);
    return VARIANTS[result] ?? VARIANTS.afterwards;
  }
  return VARIANTS.afterwards;
}

/** The contract's progress, from what Yama says. */
function followContract({ player, npcId, text }) {
  if (!isThrone(npcId)) return;
  if (text === OFFER_LINE) player.setAttribute(Common.CONTRACT_OFFERED_ATTRIBUTE, true);
  if (String(text).startsWith(SIGNED_LINE)) player.setAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE, true);
}

/** Yama's transcript asks after Icthlarin's Little Helper and the player's Ironman mode. */
function answerCondition({ player, npcId, text }) {
  if (!isThrone(npcId)) return null;
  const prose = String(text);
  if (prose.includes("Icthlarin's Little Helper")) {
    const request = { player, key: ICTHLARINS_LITTLE_HELPER, complete: false };
    Common.api.emitCustomEvent("quest:is-complete", request);
    return prose.includes("hasn't") ? request.complete !== true : request.complete === true;
  }
  if (prose.includes("Ironman")) {
    const request = { player, mode: null };
    Common.api.emitCustomEvent("ironman:mode", request);
    const iron = Boolean(request.mode) && request.mode !== "none";
    return prose.includes("not an Ironman") ? !iron : iron;
  }
  return null;
}

function startFromChat({ player, npcId, option }) {
  if (!isThrone(npcId) || option !== FIGHT_OPTION) return;
  const session = Domain.sessionOf(player);
  if (session && signed(player)) Common.later(1, () => Fight.challenge(session));
}

/** The hiscores board's lines: the player's own record (success count, soul debt, best time) and the world's. */
function hiscoresLines(player) {
  const world = Records.worldRecords();
  const number = (value) => (value > 0 ? value.toLocaleString("en-US") : "-");
  const best = (ticks) => (ticks > 0 ? Fight.formatTicks(ticks) : "-");
  return new Map([
    [HISCORES_COMPONENT.personalKills, number(Common.count(player, Common.SUCCESS_COUNT_ATTRIBUTE))],
    [HISCORES_COMPONENT.personalDeaths, number(Common.count(player, Common.SOUL_DEBT_ATTRIBUTE))],
    [HISCORES_COMPONENT.personalBest, best(Common.count(player, Common.BEST_TICKS_ATTRIBUTE))],
    [HISCORES_COMPONENT.globalKills, number(world.kills)],
    [HISCORES_COMPONENT.globalDeaths, number(world.deaths)],
    [HISCORES_COMPONENT.globalBest, best(world.best)],
  ]);
}

/** "Do you keep any record of our fights?" (Wiki transcript): the board opens as the chat ends. */
function showHiscores(player) {
  const sender = player.getPacketSender();
  sender.sendInterface(HISCORES_INTERFACE);
  for (const [component, text] of hiscoresLines(player)) sender.sendString(text, (HISCORES_INTERFACE << 16) | component);
}

/** The transcript's narration of the challenge ends the chat; the fight shows it. The hiscores board stays open after it. */
function endThroneActions(action) {
  if (!isThrone(action.npcId)) return;
  if (action.action === HISCORES_ACTION && action.target === HISCORES_TARGET) {
    action.handled = true;
    // End the talk first, then open the board without `end`: a handled action with
    // `end` makes NpcDialogues close the chat with sendInterfaceRemoval, which
    // would close the board in the same call (as Sets.GrandExchange does).
    action.end = false;
    action.player.getDialogueManager().reset();
    action.player.getPacketSender().sendInterfaceRemoval();
    showHiscores(action.player);
  } else if (action.text === FIGHT_ACTION || action.action === HISCORES_ACTION) {
    action.handled = true;
    action.end = true;
  }
}

/** Before his own contract is signed, a challenge (or a contract held out to him) gets his offer of it. */
function offerFirst(player, npc) {
  const request = { player, npc, npcId: Common.data.npcs.throneYama, variant: VARIANTS.challengeUnsigned, handled: false };
  Common.api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

/**
 * What Yama says as he is challenged after a fight (captured): a line of the Wiki's list for how the last one ended, now and
 * then, as his overhead and as a chat head with no continue button. A death draws from the escaped list, as live did (a rev 243 recording and a private sample), not the Wiki's defeated one: the data's `defeated` names it.
 */
function challengeLine(player) {
  const { challengeLines: spec } = Common.data;
  const result = player.getAttribute(Common.LAST_RESULT_ATTRIBUTE);
  player.setAttribute(Common.LAST_RESULT_ATTRIBUTE, null);
  if (!result || Math.random() >= spec.share) return null;
  let lines = spec[result];
  if (typeof lines === "string") lines = spec[lines];
  return Array.isArray(lines) && lines.length ? lines[Math.floor(Math.random() * lines.length)] : null;
}

function sayChallengeLine(player, npc, line) {
  const { challengeLines: spec } = Common.data;
  const { NpcDialogue } = Common.core;
  npc.forceChat(line);
  new NpcDialogue(0, Common.data.npcs.throneYama, line, "Yama", spec.expression).sendHeld(player);
  Common.later(spec.closeTicks, () => {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  });
}

function challenge({ player, npc }) {
  const session = Domain.sessionOf(player);
  if (!session || npc?.__yamaSession !== session || session.fight) return false;
  if (!signed(player)) return offerFirst(player, npc);
  player.getMovementQueue().reset();
  player.setPositionToFace(npc.getLocation());
  const line = challengeLine(player);
  if (line) {
    // Captured: the line on the click's tick, the fight a tick after it.
    sayChallengeLine(player, npc, line);
    Common.later(1, () => Fight.challenge(session));
  } else {
    Fight.challenge(session);
  }
  return true;
}

function attachThrone(api) {
  api.persistAttribute(Common.CONTRACT_OFFERED_ATTRIBUTE);
  api.persistAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE);
  api.onNpcDialogueVariant(throneVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", followContract);
  api.onCustomEvent("npc-dialogue:choice", startFromChat);
  api.onCustomEvent("npc-dialogue:action", endThroneActions);
  api.onNpcInteraction("Yama", { Challenge: challenge });
}

module.exports = { attachThrone, signed, offerFirst, challengeLine, hiscoresLines, showHiscores, HISCORES_INTERFACE, HISCORES_COMPONENT };
