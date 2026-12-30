"use strict";

/**
 * Captain Khaled: which transcript he plays (standard / task assigned / delivering / after a
 * loss), the Thieving level "Looking for any help?" asks for, the Wiki's missing assignment step (id U7CpW_, after "We'll see about that.") and the
 * delivery stage direction (id slk6Qf). The right-click Task option starts the same
 * conversation.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Transcript:Captain_Khaled
 */

const Common = require("./Common.StealingArtefacts");

/** Transcript step anchors from npc-dialogues.json. */
const ASSIGN_STEP = "U7CpW_";
const DELIVER_STEP = "slk6Qf";
/** "Previous", after his story: back to his first menu. */
const PREVIOUS_STEP = "hXFHwj";
/** The transcript's two branches after "Looking for any help?". */
const UNDER_LEVEL = `If the player does not have ${Common.THIEVING_LEVEL} Thieving:`;
const HAS_LEVEL = `If the player has ${Common.THIEVING_LEVEL} Thieving:`;
const HELP_OPTION = "Looking for any help?";
/**
 * The last option of his first menu, as every revision of the page had it until the edit that added the level branches
 * (13 November 2026) indented it under "Looking for any help?".
 */
const LEAVE_OPTION = { text: "I'll be on my way.", steps: [{ player: "I'll be on my way." }, { type: "end" }] };

function onDialogueVariant(context) {
  return Common.isKhaled(context.npcId) ? Common.variantFor(context.player) : null;
}

const offers = new WeakMap();

function talk({ player, npc, npcId }) {
  offers.set(player, Common.offerOf(player));
  Common.getApi().emitCustomEvent("npc-dialogue:start", {
    player, npc, npcId, variant: Common.variantFor(player), handled: false,
  });
}

/** "Looking for any help?" splits on the player's Thieving level: refused, or offered the job. */
function onDialogueCondition({ player, npcId, text }) {
  if (!Common.isKhaled(npcId)) return null;
  if (text === UNDER_LEVEL) return !Common.meetsLevel(player);
  if (text === HAS_LEVEL) return Common.meetsLevel(player);
  return null;
}

function onDialogueMenu(notice) {
  if (!Common.isKhaled(notice.npcId) || !notice.options.some((option) => option.text === HELP_OPTION)
    || notice.options.some((option) => option.text === LEAVE_OPTION.text)) return;
  notice.options = [...notice.options, LEAVE_OPTION];
}

/** U7CpW_: the missing assignment line, which ends the talk. Under 49 the level line plays instead. */
function assignStep(request) {
  request.handled = true;
  if (Common.taskOf(request.player) || Common.carriedArtefactId(request.player)) return;
  request.steps = [{
    npc: Common.meetsLevel(request.player)
      ? Common.taskLine(Common.assignTask(request.player))
      : Common.MESSAGES.level,
  }, { type: "end" }];
}

/** slk6Qf: "Captain Khaled takes the stolen item and hands the player some coins." */
function deliverStep(request, random) {
  request.handled = true;
  const offer = offers.get(request.player);
  offers.delete(request.player);
  Common.handIn(request.player, offer, random);
}

function onDialogueAction(request) {
  if (!Common.isKhaled(request.npcId)) return;
  if (request.stepId === ASSIGN_STEP) assignStep(request);
  else if (request.stepId === DELIVER_STEP) deliverStep(request);
  else if (request.stepId === PREVIOUS_STEP) {
    request.handled = true;
    request.steps = [{ type: "jump", reference: "initial" }];
  }
}

/** Fill the transcript's "[location]" with the assigned house. */
function fillLocation(request) {
  if (!Common.isKhaled(request.npcId) || typeof request.text !== "string" || !request.text.includes("[location]")) return;
  const house = Common.houseByName(Common.taskOf(request.player)?.house);
  if (house) request.text = request.text.replace("[location]", house.label);
}

module.exports = function registerKhaled(api) {
  Common.bind(api);
  api.onNpcInteraction("Captain Khaled", { "Talk-to": talk, Task: talk });
  api.onNpcDialogueVariant(onDialogueVariant);
  api.onNpcDialogueCondition(onDialogueCondition);
  api.onCustomEvent("npc-dialogue:action", onDialogueAction);
  api.onCustomEvent("npc-dialogue:menu", onDialogueMenu);
  api.onCustomEvent("npc-dialogue:line", fillLocation);
};

module.exports._test = {
  ASSIGN_STEP,
  DELIVER_STEP,
  onDialogueVariant,
  talk,
  assignStep,
  deliverStep,
  onDialogueAction,
  fillLocation,
};
