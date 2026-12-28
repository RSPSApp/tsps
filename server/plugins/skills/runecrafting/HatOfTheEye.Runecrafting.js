"use strict";

/**
 * Hat of the Eye (Wiki: Hat_of_the_Eye; Transcript:Hat_of_the_Eye).
 *
 * Using a runecrafting tiara on any Hat of the Eye attunes the player's hats to it, the tiara not
 * consumed; the attunement is kept per player, so every copy (and every colour) shares it. A worn
 * attuned hat acts as that tiara for the mysterious ruins (Runecrafting's matchesRuins uses
 * `attunedTiara`), and Check names the attunement in an item box with the hat and the tiara.
 */
const RUINS_DATA = require("../data/runecrafting-ruins.json");

const ATTUNEMENT_ATTRIBUTE = "hat-of-the-eye:tiara";
const HAT_IDS = new Set();
const HAT_NAMES = ["Hat of the Eye", "Hat of the Eye (red)", "Hat of the Eye (green)", "Hat of the Eye (blue)"];
const ATTUNE_TEXT = "You attune your hat to the power of the tiara.";
const NOT_ATTUNED_TEXT = "The hat of the eye is not attuned to any runecraft tiaras.";
/** The exact Check wording, including the Wiki's recorded slips ("Air Taiara", "Catlytic"). */
const TIARA_NAMES = new Map();

let core = null;
let pluginApi = null;
let tiaraIds = new Set();

function checkTextFor(tiaraId) {
  if (!tiaraIds.has(tiaraId)) return NOT_ATTUNED_TEXT;
  const I = core.ItemIdentifiers;
  if (tiaraId === I.AIR_TIARA) return "The hat of the eye is currently attuned to an Air Taiara.";
  if (tiaraId === I.EARTH_TIARA) return "The hat of the eye is currently attuned to an Earth Tiara.";
  if (tiaraId === I.ELEMENTAL_TIARA) return "The hat of the eye is currently attuned to an Elemental Tiara.";
  if (tiaraId === I.CATALYTIC_TIARA) return "The hat of the eye is currently attuned to a Catlytic Tiara.";
  return `The hat of the eye is currently attuned to a ${TIARA_NAMES.get(tiaraId)} Tiara.`;
}

function isHat(itemId) {
  return HAT_IDS.has(Number(itemId));
}

function attunedTiara(player) {
  const id = Number(player?.getAttribute?.(ATTUNEMENT_ATTRIBUTE) ?? 0);
  return tiaraIds.has(id) ? id : 0;
}

function check({ player, item, itemId }) {
  const id = Number(item?.getId?.() ?? itemId);
  const tiara = attunedTiara(player);
  const text = checkTextFor(tiara);
  const { DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue } = core;
  const chain = new DialogueChainBuilder();
  if (tiara > 0) chain.add(new DoubleItemStatementDialogue(0, id, tiara, text));
  else chain.add(new ItemStatementDialogue(0, id, text));
  player.getDialogueManager().startDialogues(chain);
  return true;
}

/** A tiara on the hat, or the hat on the tiara: attune this player's hats to it. */
function useTiara(event) {
  const { player, usedItem, usedWithItem } = event;
  const usedId = Number(usedItem?.getId?.() ?? event.usedItemId);
  const withId = Number(usedWithItem?.getId?.() ?? event.usedWithItemId);
  const hatFirst = isHat(usedId);
  const hat = hatFirst ? usedItem : usedWithItem;
  const tiara = hatFirst ? usedWithItem : usedItem;
  const hatId = Number(hat?.getId?.() ?? (hatFirst ? usedId : withId));
  const tiaraId = Number(tiara?.getId?.() ?? (hatFirst ? withId : usedId));
  if (!isHat(hatId) || !tiaraIds.has(tiaraId)) return false;
  event.handled = true;
  const inventory = player.getInventory();
  if (inventory.getItems()[event.usedItemSlot] !== usedItem || inventory.getItems()[event.usedWithItemSlot] !== usedWithItem) return true;
  player.setAttribute(ATTUNEMENT_ATTRIBUTE, tiaraId);
  const { DialogueChainBuilder, DoubleItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new DoubleItemStatementDialogue(0, hatId, tiaraId, ATTUNE_TEXT),
  ));
  pluginApi.emitCustomEvent("runecrafting:hat-attuned", { player, tiaraId });
  return true;
}

function attach(api) {
  pluginApi = api;
  core = api.core;
  const I = core.ItemIdentifiers;
  HAT_IDS.clear();
  for (const id of [I.HAT_OF_THE_EYE, I.HAT_OF_THE_EYE_RED_, I.HAT_OF_THE_EYE_GREEN_, I.HAT_OF_THE_EYE_BLUE_]) HAT_IDS.add(id);
  tiaraIds = new Set([...RUINS_DATA.map((ruins) => ruins.tiaraId), I.ELEMENTAL_TIARA, I.CATALYTIC_TIARA]);
  TIARA_NAMES.clear();
  for (const ruins of RUINS_DATA) TIARA_NAMES.set(ruins.tiaraId, ruins.name);
  TIARA_NAMES.set(I.ELEMENTAL_TIARA, "Elemental");
  TIARA_NAMES.set(I.CATALYTIC_TIARA, "Catalytic");
  api.persistAttribute(ATTUNEMENT_ATTRIBUTE, 0);
  api.onItemOnItem(useTiara, { noted: false });
  for (const name of HAT_NAMES) api.onItemAction(name, { Check: check });
}

module.exports = {
  attach, check, useTiara, isHat, attunedTiara, checkTextFor,
  ATTUNEMENT_ATTRIBUTE, ATTUNE_TEXT, NOT_ATTUNED_TEXT, HAT_IDS,
  _test: { check, useTiara, isHat, attunedTiara, checkTextFor, TIARA_NAMES },
};
