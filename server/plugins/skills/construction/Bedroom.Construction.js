"use strict";

const { api, ActionDialogue, Animation, CountdownTask, DialogueChainBuilder, PlayerDialogue, TaskManager } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Instance = require("./Instance.Construction");

// Bedroom shaving stands and dressers (rsprox.net rec 2610, rev 229, building mode on; see
// docs/construction.md, "Bedroom mirrors"). Haircut and Shave open the makeover interface on hair
// and facial hair, through Makeover.plugin.js (`makeover:open`), which owns the booth anim, the hat
// refusal and restore-on-close. Preen on the oak stand or a dresser poses (poh_pose_at_dresser)
// with one of five held player lines, then after three ticks offers "Change hair", "Change facial
// hair" or "Finish"; on the plain shaving stand it is only "Looking good!".
const MIRRORS = new Set(["OAK_SHAVING_STAND", "OAK_DRESSER", "TEAK_DRESSER", "FANCY_TEAK_DRESSER", "MAHOGANY_DRESSER", "GILDED_DRESSER"]);
const PLAIN_STAND = "SHAVING_STAND";
const POSE = Ids.seq("poh_pose_at_dresser");
// Each line with the chathead anim it always came with (rec 2610, 20 Preens).
const PREEN_LINES = [
  ["Looking good!", 567],
  ["Do I look okay?", 575],
  ["How about this?", 554],
  ["Hmm, how do I look?", 588],
  ["Hmm...", 592],
];
const PLAIN_LINE = PREEN_LINES[0];
const MENU_TICKS = 3;
const MENU_TITLE = "Select an option";

function mirrorAt(event) {
  const house = event.player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return null;
  return house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10)?.buildableKey ?? null;
}

function openMakeover(player, category) {
  const event = { player, category, handled: false };
  api.emitCustomEvent("makeover:open", event);
  return event.handled;
}

function preenMenu(player) {
  api.sendMultiChatboxPrompt(player, MENU_TITLE,
    "Change hair", () => openMakeover(player, "HAIR"),
    "Change facial hair", () => openMakeover(player, "FACIAL_HAIR"),
    "Finish", () => {});
}

function preen(player) {
  const [text, head] = PREEN_LINES[Math.floor(Math.random() * PREEN_LINES.length)];
  const manager = player.getDialogueManager();
  player.performAnimation(new Animation(POSE));
  // The line holds its continue back; the menu replaces it unless something else took the chatbox.
  const line = new ActionDialogue(0, { execute: () => {
    new PlayerDialogue(0, text, head).sendHeld(player);
    TaskManager.submit(new CountdownTask(player.getIndex(), MENU_TICKS, () => {
      if (manager.getCurrent?.() === line) preenMenu(player);
    }));
  } }, true);
  manager.startDialogues(new DialogueChainBuilder().add(line));
}

/** Preen, Haircut or Shave on a bedroom shaving stand or dresser. */
function useHouseMirror(event, action) {
  const key = mirrorAt(event);
  const { player } = event;
  if (key === PLAIN_STAND && action === "preen") {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, PLAIN_LINE[0], PLAIN_LINE[1])));
    return true;
  }
  if (!MIRRORS.has(key)) return false;
  if (action === "preen") return preen(player), true;
  if (action === "haircut") return openMakeover(player, "HAIR");
  if (action === "shave") return openMakeover(player, "FACIAL_HAIR");
  return false;
}

Object.assign(module.exports, { useHouseMirror });
