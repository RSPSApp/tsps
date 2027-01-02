"use strict";

/**
 * The theatre's books. Wiki (Theatre of Blood, Rewards; each book's page): each boss leaves its book
 * on the ground when it's beaten, and the grand bookshelves in the vault hold all six.
 * Captures: one private drop for 200 ticks in the completion tick. See docs/theatre-of-blood.md.
 * A book stops dropping once the player has read it (Jagex, Poll 83 QoL Changes, 26 March 2025:
 * "Lore books in Chambers and TOB will no longer drop once a player has read them"). A carried or
 * banked copy stops it too: before that update, local 1000287, 1000304 and 1000362 held all six
 * books in bank and got no drops; keeping that check beside the update's rule is an inference.
 * Estimates: jailed players still qualify,
 * and the normal Take action suffices. A bookshelf hands out the first book the player is missing.
 */

const Shared = require("./Shared.TheatreOfBlood");

const ROOM_BOOKS = {
  MAIDEN: "SERAFINAS_DIARY",
  BLOAT: "THE_BUTCHER",
  NYLOCAS: "ARACHNIDS_OF_VAMPYRIUM",
  SOTETSEG: "THE_SHADOW_REALM",
  XARPUS: "THE_WILD_HUNT",
  VERZIK: "VERZIK_VITUR_PATIENT_RECORD",
};
const FIXED_BOOK_TILES = {
  MAIDEN: { x: 3168, y: 4447, z: 0 },
  NYLOCAS: { x: 3295, y: 4248, z: 0 },
  SOTETSEG: { x: 3279, y: 4328, z: 0 },
  XARPUS: { x: 3170, y: 4387, z: 1 },
};
const BOOK_DESPAWN_TICKS = 200;
/** Books the player has read, by item id. */
const READ_ATTRIBUTE = "tob:books-read";
const READABLE = ["Serafina's diary", "The Butcher", "Arachnids of Vampyrium", "The Shadow Realm", "The Wild Hunt", "Verzik Vitur - Patient Record"];

function bookId(name) {
  return Shared.core().ItemIdentifiers[name];
}

function owns(player, id) {
  return Shared.core().Bank.owns(player, id);
}

function hasRead(player, id) {
  const read = player.getAttribute(READ_ATTRIBUTE);
  return Array.isArray(read) && read.includes(id);
}

function markRead(player, id) {
  if (hasRead(player, id)) return;
  const read = player.getAttribute(READ_ATTRIBUTE);
  player.setAttribute(READ_ATTRIBUTE, [...(Array.isArray(read) ? read : []), id]);
}

function roomWon({ room, player }) {
  const name = ROOM_BOOKS[room.key];
  const tile = FIXED_BOOK_TILES[room.key] ?? room.bookDropTile;
  if (!name || !tile) return;
  const id = bookId(name);
  if (owns(player, id) || hasRead(player, id)) return;
  const { Item, ItemOnGroundManager } = Shared.core();
  ItemOnGroundManager.registerLocation(player, new Item(id, 1), Shared.loc(tile), room.area, {
    goesGlobal: false, despawnDelay: BOOK_DESPAWN_TICKS,
  });
}

function searchShelf({ player }) {
  const { Item } = Shared.core();
  const missing = Object.values(ROOM_BOOKS).map(bookId).find((id) => !owns(player, id));
  if (missing === undefined) {
    player.sendMessage("You find nothing of interest that you don't already have.");
    return true;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  player.getInventory().add(new Item(missing, 1), true);
  player.sendMessage("You find a book amongst the ancient scripts.");
  return true;
}

function readBook({ player, itemId }) {
  if (Object.values(ROOM_BOOKS).some((name) => bookId(name) === itemId)) markRead(player, itemId);
  player.sendMessage("The writing is too faded to make out.");
}

module.exports = function registerTheatreBooks(api) {
  Shared.bind(api);
  api.persistAttribute(READ_ATTRIBUTE, []);
  api.onCustomEvent("tob:room-won", roomWon);
  Shared.onObject(api, "Grand bookshelf", searchShelf);
  for (const name of READABLE) api.onItemAction(name, { Read: readBook });
};

Object.assign(module.exports, { ROOM_BOOKS, roomWon, searchShelf, owns, readBook, hasRead, READ_ATTRIBUTE });
