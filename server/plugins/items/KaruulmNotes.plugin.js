/**
 * Mount Karuulm's old notes (docs/karuulm-notes.md): Search on the seven stone chests in the Karuulm Slayer Dungeon, Read
 * on each note and Combine, which makes the Mount Karuulm diary of all seven (its Read is in ReadingBooks). The Lithkren
 * Vault's notes work the same way (OldNotes.js).
 */
const { oldNotes } = require("./OldNotes");
const { ownsAnywhere } = require("../quests/OwnedItems.Quests");
const NOTE_TEXTS = require("./data/karuulm-notes.json").notes;

/** Each chest's own note. */
const CHESTS = {
  karuulm_crate_notes_1: "karuulm_notes_1",
  karuulm_crate_notes_2: "karuulm_notes_2",
  karuulm_crate_notes_3: "karuulm_notes_3",
  karuulm_crate_notes_4: "karuulm_notes_4",
  karuulm_crate_notes_5: "karuulm_notes_5",
  karuulm_crate_notes_6: "karuulm_notes_6",
  karuulm_crate_notes_7: "karuulm_notes_7",
};
const BOOK = "karuulm_notes_book";

// The Wiki's page of the chests (15202951): they say "crate".
const FOUND = "You find some notes in the crate which you take.";
const NOTHING = "You search the crate but find nothing of interest.";
/** Ours: the Wiki says that Combine needs all seven, not what it answers without them. */
const NOT_ALL = "You need all seven notes to combine them.";

let api;
let core;
let notes;

/** A player without a copy of the chest's own note finds it (Wiki). */
function search({ player, objectId }) {
  const { CacheDefinitions } = core;
  const chest = Object.keys(CHESTS).find((gameval) => CacheDefinitions.getLocId(gameval) === objectId);
  if (!chest) return false;
  if (ownsAnywhere(api, player, CacheDefinitions.getObjId(CHESTS[chest]))) player.sendMessage(NOTHING);
  else if (notes.find(player, CHESTS[chest])) player.sendMessage(FOUND);
  return true;
}

function combine({ player, itemId }) {
  if (!notes.includes(itemId)) return false;
  if (notes.combine(player)) notes.sayCombined(player);
  else player.sendMessage(NOT_ALL);
  return true;
}

module.exports = {
  name: "KaruulmNotes",
  description: "Karuulm Slayer Dungeon: Search the seven stone chests for the old notes, Read them, and Combine all seven into the Mount Karuulm diary.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    notes = oldNotes(core, { notes: Object.values(CHESTS), book: BOOK, texts: NOTE_TEXTS });
    api.onObjectInteraction("Stone chest", { Search: search });
    api.onItemAction("Old notes", { Read: notes.read, Combine: combine });
  },
};
