/**
 * Read on the Stronghold notes (sos_stronghold_book): the indexed book (680) from
 * plugins/areas/data/stronghold-notes.json, as the Wiki's interface images of the item and
 * Bandit-HaxUnit's local rsprox recording 1001332 show it: Read plays the read animation
 * (human_readbook), and every close stops it. A contents entry opens its chapter's spread, as rsprox
 * 331 shows for another book in this interface.
 */
const fs = require("node:fs");
const path = require("node:path");

const BOOK = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "stronghold-notes.json"), "utf8"));
const HEADING = "<col=000080>";

/** The spread each contents entry jumps to: the one its chapter's heading is on. */
const SPREAD_OF = new Map(BOOK.spreads[0][0]
  .filter((line) => typeof line === "object")
  .map(({ index }) => [index, BOOK.spreads.findIndex((spread) => spread.flat().includes(`${HEADING}${index}`))]));

let core;

function bind(api) {
  core = api.core;
}

function read({ player }) {
  const { openIndexedBook } = require("../../quests/QuestRuntime");
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("human_readbook")));
  openIndexedBook(player, { title: BOOK.title, spreads: BOOK.spreads, spreadOf: (index) => SPREAD_OF.get(index) }, () => player.performAnimation(new core.Animation(-1)));
  return true;
}

module.exports = { bind, read, BOOK, SPREAD_OF };
