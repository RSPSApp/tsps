"use strict";

/**
 * Read on Ghrim's book (3901), "Managing Thine Kingdom for Noobes": the two-page book (392), the first edition until
 * Royal Trouble is done and the 2nd Edition, with its Etceterian Citizens section, after (Wiki, Ghrim's book).
 * The words are the Wiki's Transcript:Ghrim's book. rsprox 91 t19979 (a Leagues V world, before Royal Trouble) sends the
 * first spread: the cover without "2nd Edition", then Collecting Resources running on over the page. Ours: the later
 * spreads follow that layout (data/ghrims-book.json), and where "2nd Edition" sits on the cover is not recorded.
 */

const Common = require("./Common.ManagingMiscellania");
const { openBook, bookPagesFromSpreads } = require("../../quests/QuestRuntime");
const BOOK = require("./data/ghrims-book.json");

const FIRST_EDITION = bookPagesFromSpreads(BOOK.first);
const SECOND_EDITION = bookPagesFromSpreads(BOOK.second);

function readBook({ player }) {
  openBook(player, BOOK.title, Common.rules(player).royalTrouble ? SECOND_EDITION : FIRST_EDITION);
}

module.exports = function registerBook(api) {
  api.onItemAction("Ghrim's book", { Read: readBook });
};
