/**
 * The waterlogged journal, and the crate near Henderson on the Pandemonium that has it. Once the medallion is made the
 * crate gives a lost medallion instead, also while one lies in a STASH unit (23 September 2026).
 *
 * Wiki: Crate (The Pandemonium) (oldid=15354642) and its transcript (oldid=15313764), Waterlogged journal (oldid=15329829).
 * Ours: the line for taking the journal, which the transcript leaves out; the "nothing of note" line for a player who
 * still has the journal; and that opening the journal counts as having read it.
 */
const { openIndexedBook, registerQuestWidgets } = require("../../quests/QuestRuntime");
const BOOK = require("../data/waterlogged-journal.json");
const State = require("./State.MedallionOfTheDeep");

const TEXT = {
  journal: "You search the crate and find a waterlogged journal.",
  nothing: "You search the crate, but find nothing of note.",
  medallion: "Against all common sense, the Medallion of the Deep has somehow found its way into this crate. You quickly grab it before you lose it again.",
};

function search({ player, objectId }) {
  const { CacheDefinitions, ItemIdentifiers } = State.core();
  if (objectId !== CacheDefinitions.getLocId("motd_crate")) return false;
  const made = State.is(player, State.CRAFTED);
  const itemId = made ? ItemIdentifiers.MEDALLION_OF_THE_DEEP : ItemIdentifiers.WATERLOGGED_JOURNAL;
  if (State.owns(player, itemId)) player.sendMessage(TEXT.nothing);
  else if (!State.give(player, itemId)) State.noRoom(player);
  else if (made) State.box(player, TEXT.medallion, itemId);
  else player.sendMessage(TEXT.journal);
  return true;
}

function read({ player }) {
  openIndexedBook(player, { title: BOOK.title, spreads: BOOK.spreads, spreadOf: (entry) => BOOK.index[entry], reading: true });
  State.set(player, State.READ);
}

function attach(api) {
  registerQuestWidgets(api);
  api.onObjectInteraction("Crate", { Search: search });
  api.onItemAction("Waterlogged journal", { Read: read });
}

module.exports = { attach };
