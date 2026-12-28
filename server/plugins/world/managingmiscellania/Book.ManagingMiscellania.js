"use strict";

/**
 * Read on Ghrim's book (3901): the two-page book (392), the first edition until Royal Trouble is done and the 2nd
 * Edition, with its Etceterian Citizens section, after (Wiki, Ghrim's book). The words are the Wiki's Transcript:Ghrim's
 * book. rsprox 91 t19979 (a Leagues V world, before Royal Trouble) sends the first spread, titled "Managing Thine Kingdom
 * for Noobes": the cover without "2nd Edition", then Collecting Resources. The Wiki's five pictures of the 2nd Edition
 * give the rest (data/ghrims-book.json): the title "Managing Thine Kingdom for Noobes, 2nd Edition", "2nd Edition" in dark
 * blue on the cover, and every section starting a new page, five spreads in all. Ours: the first edition past its first
 * spread has no recording or picture; it is paged as the 2nd and ends on page 8.
 */

const Common = require("./Common.ManagingMiscellania");
const { openBook, bookPagesFromSpreads } = require("../../quests/QuestRuntime");
const BOOK = require("./data/ghrims-book.json");

const FIRST_EDITION = bookPagesFromSpreads(BOOK.first);
const SECOND_EDITION = bookPagesFromSpreads(BOOK.second);

function readBook({ player }) {
  if (Common.rules(player).royalTrouble) openBook(player, BOOK.secondTitle, SECOND_EDITION);
  else openBook(player, BOOK.title, FIRST_EDITION);
}

module.exports = function registerBook(api) {
  api.onItemAction("Ghrim's book", { Read: readBook });
};
