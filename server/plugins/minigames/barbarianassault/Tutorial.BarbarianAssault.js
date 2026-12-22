"use strict";

/**
 * The Barbarian Assault newcomer gate, as captured (local rsprox 1001398, ticks 875-907, a
 * player new to the minigame):
 * - Commander Connad's Get-rewards before the tutorial: a messagebox, "You can't claim any
 *   rewards until you have completed the tutorial.<br>Go and see Captain Cain.";
 * - Captain Cain's Tutorial before speaking to him: "You'd best introduce yourself first!";
 * - Talk-to Captain Cain: his introduction (npc-dialogues.json, before-starting-the-tutorial),
 *   and "Let's skip the training, I'm an expert already." sets barbassault_arenanewb (3264)
 *   to 11 as his reply opens; Get-rewards then opens the reward shop (491).
 * The state is saved per player and sent on login. A player who already has Honour Points, a
 * role above level 1 or a Queen kill counts as past the tutorial (Ours: a migration for saves
 * from before the gate).
 * Ours: the tutorial itself (Sir, yes sir! / Tutorial after the introduction) is not modelled;
 * those fall through to the existing behaviour.
 */
const data = require("./Data.BarbarianAssault");

const ATTRIBUTE = "barbarian-assault:tutorial";
const VARBIT = "barbassault_arenanewb";
/** barbassault_arenanewb: 0 never spoken to Captain Cain, 11 training skipped (captured). */
const NEW = 0;
const SKIPPED = 11;
const COMMANDER = "Commander Connad";
const CAPTAIN = "Captain Cain";
const CAPTAIN_NPC = "barbassault_barbarian_captain";
const COMMANDER_NPC = "barbassault_barbarian_commander";
const VARIANT_COMMANDER_NEW = "before-speaking-to-captain-cain";
const SKIP_REPLY = "Really? You don't look like one.";
const VARIANT_NEW = "before-starting-the-tutorial";
const VARIANT_DONE = "after-completing-the-tutorial";
const REWARDS_LOCKED = "You can't claim any rewards until you have completed the tutorial.<br>Go and see Captain Cain.";
const TUTORIAL_CONDITION = "right-click 'Tutorial' option";
const INTRODUCE_FIRST = "You'd best introduce yourself first!";

let api = null;

function veteran(player) {
  const attrs = data.ATTRIBUTE;
  if (Number(player.getAttribute?.(attrs.QUEEN_KILLS)) > 0) return true;
  return data.ROLES.some((role) => Number(player.getAttribute?.(attrs.POINTS[role])) > 0
    || Number(player.getAttribute?.(attrs.LEVEL[role])) > 1);
}

function state(player) {
  const value = Number(player.getAttribute?.(ATTRIBUTE));
  if (Number.isInteger(value) && value > NEW) return value;
  return veteran(player) ? SKIPPED : NEW;
}

function sync(player) {
  const id = api?.core?.CacheDefinitions?.getVarbitId?.(VARBIT);
  const value = state(player);
  if (Number.isInteger(id)) player.getPacketSender?.()?.sendVarbit?.(id, value);
}

function setState(player, value) {
  player.setAttribute(ATTRIBUTE, value);
  sync(player);
}

function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = api.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function getRewards({ player }) {
  if (state(player) >= SKIPPED) return false;
  statement(player, REWARDS_LOCKED);
  return true;
}

function tutorial({ player }) {
  if (state(player) !== NEW) return false;
  statement(player, INTRODUCE_FIRST);
  return true;
}

function isCaptain(npcId) {
  return npcId != null && npcId === api.core.CacheDefinitions?.getNpcId?.(CAPTAIN_NPC);
}

/**
 * The introduction opens with the Tutorial option's line as a condition; Talk-to never plays
 * it (captured: Talk-to starts at "Hello. What's this place?"), and Tutorial is answered above.
 */
function condition({ player, npcId, text }) {
  if (!player || !isCaptain(npcId) || typeof text !== "string") return null;
  return text.includes(TUTORIAL_CONDITION) ? false : null;
}

function isCommander(npcId) {
  return npcId != null && npcId === api.core.CacheDefinitions?.getNpcId?.(COMMANDER_NPC);
}

/**
 * Wiki (Transcript:Commander Connad, "Before speaking to Captain Cain"): Connad won't talk to a
 * player who hasn't, so his menu (and its reward shop) stays shut until then.
 */
function variant({ player, npcId }) {
  if (!player) return null;
  if (isCommander(npcId)) return state(player) === NEW ? VARIANT_COMMANDER_NEW : null;
  if (!isCaptain(npcId)) return null;
  return state(player) >= SKIPPED ? VARIANT_DONE : VARIANT_NEW;
}

/** Queued with the option's lines; `before` runs as the reply opens (captured: same tick). */
function line(request) {
  const { player, npcId, text } = request ?? {};
  if (!player || typeof text !== "string" || !isCaptain(npcId) || !text.startsWith(SKIP_REPLY)) return;
  const prior = request.before;
  request.before = () => {
    prior?.();
    if (state(player) < SKIPPED) setState(player, SKIPPED);
  };
}

function attach(pluginApi) {
  api = pluginApi;
  pluginApi.persistAttribute?.(ATTRIBUTE, NEW);
  pluginApi.onPlayerLogin?.(({ player }) => sync(player));
  pluginApi.onNpcInteraction?.(COMMANDER, { "Get-rewards": getRewards });
  pluginApi.onNpcInteraction?.(CAPTAIN, { Tutorial: tutorial });
  pluginApi.onNpcDialogueVariant?.(variant);
  pluginApi.onNpcDialogueCondition?.(condition);
  pluginApi.onCustomEvent?.("npc-dialogue:line", line);
}

module.exports = {
  ATTRIBUTE, VARBIT, NEW, SKIPPED, REWARDS_LOCKED, INTRODUCE_FIRST,
  attach, state, getRewards, tutorial, variant, condition, line,
};
