"use strict";

/**
 * The Camelot squire outside the training room. King's Ransom owns the quest conversation and emits
 * `knight-waves:squire` once it is complete. The words are the page's ("Squire (Camelot)", npc-dialogues.json) with the
 * recording's order and its own lines for a returning knight (local 1003266, t821-860).
 */
const Common = require("./Common.KnightWaves");
const Room = require("./Room.KnightWaves");
const { startTranscript, loadTranscripts } = require("../../quests/QuestRuntime");

const SQUIRE = 4353;
const PAGE = "Squire (Camelot)";
const RULES = "before-completing-the-knight-waves";
const ENTER = "knight-waves:enter";
const HEARD = "knight-waves:rules-heard";

const optionsOf = (steps) => steps.find((step) => step.type === "choice").options;

/** The topics menu, its options as live writes them. */
function topics(rules) {
  return { type: "choice", options: optionsOf(rules).map((option) => ({ ...option, text: option.text.endsWith(".") ? option.text : `${option.text}.` })) };
}

function talk(player) {
  const page = loadTranscripts(Common.api)[PAGE].variants;
  if (Common.completed(player) >= Common.COMPLETE) return page["after-completing-the-knight-waves"];
  const opening = page[RULES];
  const rules = optionsOf(opening)[0].steps;
  if (Common.completed(player) > 0) {
    return [{ npc: "Greetings, my [lord/lady/liege]. Have you returned to finish your training?" }, { type: "choice", options: [
      { text: "Yes", steps: [
        { player: "Yes." },
        { npc: "Very good. Remember: no magic, no ranged, no prayer. You will begin fighting with the last knight you were fighting when you left. If you die, you will keep your items and be returned safely here." },
        { npc: "Let us begin..." },
        { type: "action", id: ENTER, text: "" },
      ] },
      { text: "No", steps: [{ player: "No." }, { npc: "Very well, perhaps another time." }] },
      { text: "Can you remind me how this works?", steps: [topics(rules)] },
    ] }];
  }
  if (player.getAttribute(Common.INSTRUCTED_ATTRIBUTE) === true) {
    return [{ npc: "Good day, my [lord/lady/liege]. Is there anything I can do for you?" }, topics(rules)];
  }
  const menu = opening.find((step) => step.type === "choice");
  return opening.map((step) => step !== menu ? step : { ...menu, options: [
    { ...menu.options[0], steps: [...rules.filter((line) => line.type !== "choice"), { type: "action", id: HEARD, text: "" }, topics(rules)] },
    ...menu.options.slice(1),
  ] });
}

function squireDialogue(event) {
  const { player, npcId, npc } = event;
  if (npcId !== SQUIRE || !Common.kingsRansomComplete(player)) return;
  if (startTranscript(Common.api, player, npcId, PAGE, RULES, () => talk(player), npc)) event.handled = true;
}

function act(event) {
  const id = event.step?.id;
  if (id === HEARD) {
    event.handled = true;
    event.player.setAttribute(Common.INSTRUCTED_ATTRIBUTE, true);
    event.player.getPacketSender().sendVarbit(Common.INSTRUCTED_VARBIT, 1);
  } else if (id === ENTER) {
    event.handled = true;
    event.end = true;
    queueMicrotask(() => { if (event.player.isRegistered?.() !== false) Room.enterRoom(event.player); });
  }
}

function attachSquire(api) {
  api.onCustomEvent("knight-waves:squire", squireDialogue);
  api.onCustomEvent("npc-dialogue:action", act);
}

module.exports = { attachSquire, squireDialogue, SQUIRE, PAGE };
