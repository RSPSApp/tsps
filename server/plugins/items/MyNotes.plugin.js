/**
 * My notes (Otto's logbook) and the 26 Ancient pages: "Copy to log" writes a page into the player's own logbook and Read
 * shows the pages copied so far, in order. The text, both messages and the even chance of each page are the OSRS Wiki's
 * (My notes, Transcript:My notes, Skeleton (Ancient Cavern)); see docs/reading-books.md.
 */
const { openBook, bookPagesFromSpreads, registerQuestWidgets } = require("../quests/QuestRuntime");
/** Per Ancient page, in item order: its lines in the book, a blank one after each paragraph. */
const NOTES = require("./data/my-notes.json");

/** One bit per page copied. */
const COPIED_ATTRIBUTE = "my_notes_pages";
const LINES_PER_PAGE = 15;

const copied = (player) => Number(player.getAttribute(COPIED_ATTRIBUTE)) || 0;

/** The book's spreads for the pages in `bits`; one empty spread with none copied. */
function spreads(bits) {
  const lines = NOTES.flatMap((text, page) => (bits & (1 << page) ? text : []));
  const result = [];
  do {
    result.push([lines.splice(0, LINES_PER_PAGE), lines.splice(0, LINES_PER_PAGE)]);
  } while (lines.length);
  return result;
}

module.exports = {
  name: "MyNotes",
  description: "Lets players copy Ancient pages into My notes and read them, and makes all 26 pages drop.",
  members: true,
  register(api) {
    const { ItemIdentifiers, Misc } = api.core;
    const FIRST_PAGE = ItemIdentifiers.ANCIENT_PAGE;
    registerQuestWidgets(api);
    api.persistAttribute(COPIED_ATTRIBUTE, 0);

    api.onItemAction("Ancient page", {
      "Copy to log": ({ player, itemId }) => {
        const page = itemId - FIRST_PAGE;
        if (!NOTES[page]) return false;
        const bits = copied(player);
        const known = bits & (1 << page);
        if (!known) player.setAttribute(COPIED_ATTRIBUTE, bits | (1 << page));
        player.getPacketSender().sendMessage(known
          ? "You already have this information in your logbook."
          : "You copy the scrap of information to your logbook.");
      },
    });
    api.onItemAction("My notes", {
      Read: ({ player }) => openBook(player, "My notes", bookPagesFromSpreads(spreads(copied(player)))),
    });
    // The drop tables list only the first page, for "an Ancient page".
    api.onCustomEvent("npc-drops:roll", ({ drops }) => {
      for (const drop of drops ?? []) {
        if (drop.itemId === FIRST_PAGE) drop.itemId += Misc.randomInclusive(0, NOTES.length - 1);
      }
    });
  },
};
