"use strict";

/**
 * The Retired sailor at the Ruins of Unkah (npc 10612, `tempoross_hut_character`, cache
 * options Talk-to and Exchange) takes certain reward items in trade for 25 soaked pages
 * each (Wiki, Transcript:Retired sailor).
 *
 * Using an item on him exchanges it with a message box, and anything else gets his
 * "No thank you.". Only the empty tome's box and the refusal are in the transcript's
 * "Using items on the retired sailor" section; the barrel and tackle box lines are
 * borrowed from its "Exchange interface" section, and the big harpoonfish has no
 * recorded line anywhere, so its wording follows theirs. The sailor's Exchange menu
 * opens an exchange interface with the same trades; that interface is not built yet
 * (no recording of it was found).
 */

const Shared = require("./Shared.Tempoross");

const { NPC } = Shared;
const PAGES = 25;

/** Item identifier -> the exchange box's text: the tome's as the item-on section
 * gives it; the barrel's and tackle box's borrowed from the Exchange interface
 * section; the big harpoonfish's following theirs (ours, unrecorded). */
const BOX_TEXT = new Map([
  ["FISH_BARREL", "You exchange a barrel for 25 soaked pages."],
  ["TACKLE_BOX", "You exchange a tackle box for 25 soaked pages."],
  ["TOME_OF_WATER_EMPTY_", "You exchange a tome for 25 soaked pages."],
  ["BIG_HARPOONFISH", "You exchange a big harpoonfish for 25 soaked pages."],
]);

let exchanges = null;

function exchangeTable() {
  if (!exchanges) {
    const ids = Shared.core().ItemIdentifiers;
    exchanges = new Map([...BOX_TEXT].map(([name, text]) => [ids[name], text]));
  }
  return exchanges;
}

/** An item used on the Retired sailor: traded for pages, or politely refused. */
function exchangeOnSailor(event) {
  if (event.target?.getId?.() !== NPC.RETIRED_SAILOR) return;
  event.handled = true;
  const { player, itemId } = event;
  const text = exchangeTable().get(itemId);
  if (!text) {
    Shared.npcSays(player, NPC.RETIRED_SAILOR, "No thank you.");
    return;
  }
  const pages = Shared.core().ItemIdentifiers.SOAKED_PAGE;
  player.getInventory().delete(itemId, 1);
  player.getInventory().adds(pages, PAGES);
  player.getInventory().refreshItems();
  const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, itemId, text),
    new EndDialogue(1),
  ));
}

function attachExchange(api) {
  api.onItemOnNpc(exchangeOnSailor);
}

module.exports = { attachExchange, exchangeOnSailor, BOX_TEXT, PAGES };
