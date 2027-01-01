"use strict";

/**
 * The books the raid's bosses leave behind: objects to Take, for every raider, not items on the floor.
 *
 * rsprox captures (820, 843, 3282, 3285, 3389 and three later solo runs: 34 placings, no exception):
 * - Tekton's, Vasa's and the large Muttadile's appear as he goes, on the middle of his last tile and turned any way.
 * - The Vanguards' appears as their exit crystal goes, on its north-east tile; Vespula's with her potions. Neither turns.
 * - They appear for a raider who has read them too, and stay once taken. The Wiki lists each as an "Always" drop, "no
 *   longer dropped after reading the book"; the captures show no such item on the floor.
 * Take (the notes and the diary, two solo takes; the creature keeper's journal the same): the tick after turning to it,
 * anim 827 and sound 2582 (both 10 cycles' delay), the item and its box, "You take the notes." / "You take the diary.".
 * Ours: the other three's words, and what is said to a raider already carrying one or with no room.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");

const BOOKS = {
  VASA_NISTIRIO: { object: 30020, item: 20888, word: "manifesto" },
  TEKTON: { object: 30022, item: 20890, word: "journal" },
  VESPULA: { object: 30025, item: 20893, word: "notes" },
  VANGUARDS: { object: 30026, item: 20895, word: "judgement" },
  MUTTADILES: { object: 30031, item: 20897, word: "diary" },
};
const PICK_UP = { ANIM: 827, DELAY: 10, SOUND: 2582 };

/** A book on `at`; `rotation` is any of the four unless given. */
function leaveBook(room, book, at, rotation = Shared.random(0, 3)) {
  const { GameObject, ObjectManager } = Shared.core();
  ObjectManager.register(new GameObject(book.object, at, 10, rotation, room.map), true);
}

/** The book of a boss that has just gone, `offset` tiles in from its south-west one. */
function leaveBossBook(room, book, npc, offset) {
  leaveBook(room, book, npc.getLocation().clone().add(offset, offset));
}

function bookBox(player, item, text) {
  const { DialogueChainBuilder, ItemStatementDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, item, text)));
}

/** Picked up the tick after: the animation, the book and its box together. */
function pickUpBook(player, item, text) {
  const raid = Raid.raidOf(player);
  Shared.later(player, 1, () => {
    if (Raid.raidOf(player) !== raid || player.getInventory().getFreeSlots() <= 0) return;
    player.performAnimation(new (Shared.core().Animation)(PICK_UP.ANIM, PICK_UP.DELAY));
    Shared.sound(player, PICK_UP.SOUND, PICK_UP.DELAY);
    Shared.give(player, item);
    bookBox(player, item, text);
  });
}

function takeBook({ player, objectId }) {
  if (!Raid.raidOf(player)) return false;
  const { item, word } = Object.values(BOOKS).find((book) => book.object === objectId);
  if (Shared.has(player, item)) {
    bookBox(player, item, `You already have the ${word}.`);
  } else if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage("You need some more free inventory space to pick it up.");
  } else {
    pickUpBook(player, item, `You take the ${word}.`);
  }
  return true;
}

/** The drop tables list the books (Wiki); in the raid they are the objects above instead. */
function notOnTheFloor({ npc, drops }) {
  if (!npc?.__coxRoom) return;
  const items = Object.values(BOOKS).map((book) => book.item);
  for (let i = drops.length - 1; i >= 0; i--) if (items.includes(drops[i].itemId)) drops.splice(i, 1);
}

module.exports = function registerCoxBooks(api) {
  Shared.bind(api);
  Shared.onObjectIds(api, Object.values(BOOKS).map((book) => book.object), takeBook);
  api.onCustomEvent("npc-drops:add", notOnTheFloor);
};

Object.assign(module.exports, { BOOKS, leaveBook, leaveBossBook, bookBox, pickUpBook, takeBook, notOnTheFloor });
