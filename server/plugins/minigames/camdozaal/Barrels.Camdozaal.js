"use strict";

/**
 * The five pickaxe barrels in the Ruins of Camdozaal (OSRS Wiki: Barrel (Ruins of Camdozaal)).
 *
 * rsprox 2026-11-17 (rev 242.1, barrel at 2961,5807): Take-pickaxe plays the reach
 * animation (832) and opens an item box with the bronze pickaxe, "You take a pickaxe
 * from the barrel.", logged to chat. Wiki: a bronze pickaxe "only when no pickaxe is
 * in your inventory"; the barrels never run out. The refusals are text boxes, a full inventory's
 * first (Wiki, Transcript:Barrel (Ruins of Camdozaal), oldid=14365397).
 */
const S = require("./Shared.Camdozaal");

const BARREL = "camdozaal_pickaxe_barrel";
const REACH_SEQ = 832;
const TAKEN = "You take a pickaxe from the barrel.";
const ALREADY_HAVE = "You already have a pickaxe. Best leave these ones here in case someone else needs one.";
const NO_SPACE = "You need one free inventory space to take a pickaxe.";

/** Any pickaxe Mining knows, carried in the inventory (the Wiki's condition). */
function carriesPickaxe(player) {
  return player.getInventory().getItems().some(item => {
    if (!item || item.getId() < 0) return false;
    const request = { player, itemId: item.getId(), pickaxe: null };
    S.pluginApi().emitCustomEvent("mining:pickaxe", request);
    return request.pickaxe != null;
  });
}

function say(player, text) {
  const core = S.core();
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.StatementDialogue(0, text))
    .add(new core.EndDialogue(1)));
}

function takePickaxe({ player, objectId }) {
  const core = S.core();
  if (objectId !== core.CacheDefinitions.getLocId(BARREL)) return false;
  if (player.getInventory().getFreeSlots() < 1) return say(player, NO_SPACE);
  if (carriesPickaxe(player)) return say(player, ALREADY_HAVE);
  const pickaxe = core.ItemIdentifiers.BRONZE_PICKAXE;
  player.performAnimation(new core.Animation(REACH_SEQ));
  player.getInventory().adds(pickaxe, 1);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, pickaxe, TAKEN))
    .add(new core.EndDialogue(1)));
}

module.exports = function attach(api) {
  api.onObjectInteraction("Barrel", { "Take-pickaxe": takePickaxe });
};
