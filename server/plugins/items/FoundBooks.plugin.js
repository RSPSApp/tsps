/**
 * Books that lie in a crate, on shelves or among boxes: Search gives a player who owns none a copy (docs/reading-books.md,
 * "Books in crates and on shelves"). Reading them is in ReadingBooks.
 */
const { ownsAnywhere } = require("../quests/OwnedItems.Quests");
const { STAGE, stageOf } = require("../bosses/zulrah/Access.Zulrah");

/** Ours, for the places whose line the Wiki doesn't give. */
const FOUND = "You find a book.";

const PLACES = {
  // The Farming Guild (Wiki, oldid=14850392 and 14850391).
  fguild_book_flowers_loc: { book: "fguild_book_flowers" },
  fguild_book_bushes_loc: { book: "fguild_book_bushes" },
  fguild_book_hops_loc: { book: "fguild_book_hops" },
  fguild_book_allotments_loc: { book: "fguild_book_allotments" },
  fguild_book_herbs_loc: { book: "fguild_book_herbs" },
  fguild_book_trees_loc: { book: "fguild_book_trees" },
  fguild_book_fruit_loc: { book: "fguild_book_fruit" },
  // Zul-Andra: "after speaking to" High Priestess Zul-Harcinqa (Wiki, Ohn's diary, oldid=15397116). Ours: only once she has
  // told of Zulrah, as nothing is kept of a talk without it.
  snakeboss_crate: { book: "snakeboss_book", canFind: (player) => stageOf(player) >= STAGE.TOLD },
  // Rellekka (Wiki, Transcript:Boxes (Ballad of the Basilisk), oldid=15313206).
  vikingexile_boxes_ballad: {
    book: "vikingexile_ballad",
    found: "You find a scroll in the boxes which you take.",
    nothing: "You search the boxes but find nothing of interest.",
  },
};

let api;

function search({ player, objectId, definition }) {
  const { CacheDefinitions } = api.core;
  const place = Object.entries(PLACES).find(([gameval]) => CacheDefinitions.getLocId(gameval) === objectId)?.[1];
  if (!place) return false;
  const bookId = CacheDefinitions.getObjId(place.book);
  const inventory = player.getInventory();
  if (place.canFind?.(player) === false || ownsAnywhere(api, player, bookId)) {
    player.sendMessage(place.nothing ?? `You search the ${definition.getName().toLowerCase()} but find nothing.`);
  } else if (inventory.isFull()) {
    inventory.full();
  } else {
    inventory.adds(bookId, 1);
    player.sendMessage(place.found ?? FOUND);
  }
  return true;
}

module.exports = {
  name: "FoundBooks",
  description: "Search finds the books that lie in crates and on shelves: the Farming Guild's seven volumes of Gielinor's Flora, Ohn's diary in Zul-Andra and the Ballad of the Basilisk in Rellekka.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    for (const name of ["Crate", "Shelves", "Boxes"]) api.onObjectInteraction(name, { Search: search });
  },
};
