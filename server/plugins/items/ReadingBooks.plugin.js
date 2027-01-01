/**
 * Read on the books that open in the two-page book viewer (392): the Construction guide, the
 * Glassblowing book (with its item pictures), the Archaeologist's diary, the Lithkren vault notes
 * (rsprox.net 231/00722 ticks 1717-1723), the rotten diary and the Tattered journal from The Blood
 * Moon Rises (rsprox.net recording 4288, rev 239, tick 19533: one spread, both page buttons
 * hidden), the Journal page from the Icyene Graveyard's mud mound (rsprox 231/00392 ticks 8232,
 * 8280: one spread, both page buttons hidden) and the three Slepe Sisterhood books (rsprox 391);
 * on the scrolls that open in the long scroll (625): the Castle Drakan poem scroll and the Elixir
 * of Everlasting (rsprox 392 tick 523); and on the Crombwick deed, which opens the handwritten
 * scroll (rsprox 391 tick 4736), as does Buried Alive (the Wiki's transcript and picture; no capture). Desert Treasure I's Translation is from an rsprox capture of a
 * full run (rev 243, ticks 464-470), where Asgarnia Smith's "Read book" opens it. The Grand Tree's Translation book and Glough's journal (books) and
 * Hazelmere's scroll, Invasion plans and Lumber order, and The Hand in the Sand's Bert's and Sandy's
 * rotas (long scroll) use the Wiki transcript text; no capture of those reads exists. The Hunter Guild's three papers are
 * the Wiki's transcripts too (docs/reading-books.md). The seven Chambers of Xeric books are as two solo recordings read them.
 * Reading changes nothing in the inventory.
 */
const { openBook, openIndexedBook, openLongScroll, bookPagesFromSpreads, registerQuestWidgets } = require("../quests/QuestRuntime");
const books = require("./data/reading-books.json");
const scrolls = require("./data/reading-scrolls.json");
const indexedBooks = require("./data/reading-indexed-books.json");

const READING_BOOKS = Object.entries(books)
  .filter(([name]) => !name.startsWith("_"))
  .map(([name, { title, spreads, intro }]) => ({ name, title, intro, pages: bookPagesFromSpreads(spreads) }));
const READING_SCROLLS = Object.entries(scrolls)
  .filter(([name]) => !name.startsWith("_"))
  .map(([name, entry]) => ({ name, ...entry }));

/** The indexed books (680), with a contents page: the Cocktail guide (rsprox recording, every page turned), the Brewin' guide and the Mount Karuulm diary (docs/reading-books.md). */
const INDEXED_BOOKS = Object.entries(indexedBooks)
  .filter(([name]) => !name.startsWith("_"))
  .map(([name, { title, spreads, index }]) => ({ name, title, spreads, spreadOf: (entry) => index[entry] }));

/**
 * A book whose Read first has the player say a line (the Moonclan manual's missing words); the book opens on Continue, and the
 * line leaves the chatbox on that tick (the PR author's RSProx capture, 2026-12-19, tick 1382: if_opensub book (392), then
 * if_closesub chatbox:chatmodal chat_right (217)). Left open, its continue ran on past the chain's end and shut the book.
 */
function readAfterIntro(api, player, book) {
  const { DialogueChainBuilder, PlayerDialogue, ActionDialogue } = api.core;
  const chain = new DialogueChainBuilder();
  chain.add(new PlayerDialogue(0, book.intro.text, book.intro.head));
  chain.add(new ActionDialogue(1, { execute: () => {
    openBook(player, book.title, book.pages);
    player.getPacketSender().closeChatForPlayerAction();
  } }));
  player.getDialogueManager().startDialogues(chain);
}

/** A handwritten scroll: every line component is written, blanks too, then it opens (rsprox 391 tick 4736). */
function openHandwriting(api, player, { interface: gameval, lines }) {
  const sender = player.getPacketSender();
  lines.forEach((line, index) => {
    sender.sendString(line, api.core.CacheDefinitions.getComponentId(`${gameval}:messagescroll${index + 1}_hw`));
  });
  sender.sendInterfaceScript(2524, [-1, -1]).sendInterface(api.core.CacheDefinitions.getInterfaceId(gameval));
}

/** Read on a scroll entry: the handwritten scroll for a `handwriting` entry, else the long scroll. */
function readScroll(api, scroll) {
  return ({ player }) => (scroll.handwriting
    ? openHandwriting(api, player, scroll.handwriting)
    : openLongScroll(player, scroll.title, scroll.lines));
}

module.exports = {
  name: "ReadingBooks",
  description: "Lets players read the Construction guide, the Glassblowing book, the Archaeologist's diary, the Lithkren vault notes, the rotten diary, the Tattered journal, the mud mound's Journal page, the Mount Karuulm diary, the Hunter Guild's three papers, the Castle Drakan poem scroll and the Slepe Sisterhood books and papers.",
  members: true,
  READING_BOOKS,
  READING_SCROLLS,
  INDEXED_BOOKS,
  register(api) {
    registerQuestWidgets(api);
    for (const book of READING_BOOKS) {
      api.onItemAction(book.name, { Read: ({ player }) => (book.intro ? readAfterIntro(api, player, book) : openBook(player, book.title, book.pages)) });
    }
    for (const { name, title, spreads, spreadOf } of INDEXED_BOOKS) {
      api.onItemAction(name, { Read: ({ player }) => openIndexedBook(player, { title, spreads, spreadOf, reading: true }) });
    }
    for (const scroll of READING_SCROLLS) api.onItemAction(scroll.name, { Read: readScroll(api, scroll) });
  },
};
