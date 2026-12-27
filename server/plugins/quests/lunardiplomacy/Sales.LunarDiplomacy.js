"use strict";

/**
 * The Oneiromancer's sale of lost Lunar equipment once Lunar Diplomacy is done (Wiki, Oneiromancer: the price of each
 * piece; Transcript:Oneiromancer: the words and the order she goes through the pieces). The same talk is in her Dream
 * Mentor and Dragon Slayer II menus, with the same steps. Before the quest is done she replaces them for free
 * (LunarDiplomacy.Quest.js).
 */
const { ownsAnywhere } = require("../OwnedItems.Quests");

const PAGE = "Oneiromancer";
const VARIANT = "standard-dialogue";
const GREETING = "Hello there. What do you want to talk about?";
const ISLAND_OPTION = "The state of the island.";
/** The last line before her offers. */
const LAST_ISLAND_LINE = "your knowledge!";
const PAY_OPTION = "Yeah, I'll pay that!";
const NO_THANKS = "No thanks.";
const NEXT_PIECE = "Continues to next missing item";
const STAFF_PRICE = 30_000;
const STEP = {
  STAFF_LOST: "ID8Uon", STAFF_POOR: "s1VFU-", STAFF_PAID: "5vzxJN",
  PIECE_LOST: "-B7QlG", PIECE_POOR: "czDgHR", PIECE_PAID: "tOJ47p",
};
const FULL_PACK = new Set(["fq6h_-", "QjbNFr"]);
const ROOM = new Set(["DZxM9C", "cPbMVy"]);

/** `npcIds`: her forms; `isComplete(player)`: Lunar Diplomacy done; `transcripts()`: the dialogue data. */
function createLunarSales(api, { npcIds, isComplete, transcripts }) {
  const { ItemIdentifiers: Items } = api.core;
  // The transcript's order, and each piece as the quest's own lines name it ("I've lost my Lunar Trousers.").
  const PIECES = [
    { item: Items.LUNAR_HELM, name: "Helm", price: 15_000 },
    { item: Items.LUNAR_TORSO, name: "Torso", price: 120_000 },
    { item: Items.LUNAR_LEGS, name: "Trousers", price: 80_000 },
    { item: Items.LUNAR_GLOVES, name: "Gloves", price: 10_000 },
    { item: Items.LUNAR_BOOTS, name: "Boots", price: 10_000 },
    { item: Items.LUNAR_CAPE, name: "Cape", price: 12_000 },
    { item: Items.LUNAR_AMULET, name: "Amulet", price: 4_000 },
    { item: Items.LUNAR_RING, name: "Ring", price: 2_000 },
  ];
  /** player -> { from, offered }: the piece she goes on from and the one she is offering, as places in PIECES. */
  const talks = new WeakMap();

  const hers = (event) => npcIds.has(event.npcId) && isComplete(event.player);
  const coins = (player) => player.getInventory().getAmount(Items.COINS);
  const hasRoom = (player) => player.getInventory().getFreeSlots() > 0;

  /** Nowhere the player could fetch it from: a piece in the house's costume room is not lost (Wiki, Oneiromancer: Trivia). */
  function isLost(player, item) {
    if (ownsAnywhere(api, player, item)) return false;
    const stored = { player, itemIds: [item], mode: "inspect", count: 0 };
    api.emitCustomEvent("construction:costume-retrieve", stored);
    return !(stored.count > 0);
  }

  function nextLost(player) {
    return PIECES.findIndex(({ item }, index) => index >= (talks.get(player)?.from ?? 0) && isLost(player, item));
  }

  const offered = (player) => PIECES[talks.get(player)?.offered ?? -1] ?? null;

  function dreamMentorDone(player) {
    const request = { player, key: "dream_mentor", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** Her own page's talk before Dream Mentor is done, whose menu asks about Cyrisus: she starts with the island. */
  const beforeCyrisus = (event) => event.playing?.page === PAGE && event.playing.variant === VARIANT && !dreamMentorDone(event.player);

  function answerCondition(event) {
    if (!hers(event)) return null;
    const { player, stepId } = event;
    if (FULL_PACK.has(stepId)) return !hasRoom(player);
    if (ROOM.has(stepId)) return hasRoom(player);
    switch (stepId) {
      case STEP.STAFF_LOST: return isLost(player, Items.LUNAR_STAFF);
      case STEP.STAFF_POOR: return coins(player) < STAFF_PRICE;
      case STEP.STAFF_PAID: return coins(player) >= STAFF_PRICE;
      case STEP.PIECE_LOST: return nextLost(player) >= 0;
      case STEP.PIECE_POOR: return coins(player) < (offered(player)?.price ?? Infinity);
      case STEP.PIECE_PAID: return coins(player) >= (offered(player)?.price ?? Infinity);
      default: return null;
    }
  }

  function sell(event, item, price) {
    const { player } = event;
    if (!hasRoom(player) || coins(player) < price || !isLost(player, item)) {
      event.end = true;
      return;
    }
    player.getInventory().deleteNumber(Items.COINS, price);
    player.getInventory().adds(item, 1);
  }

  function handleCondition(event) {
    if (!hers(event)) return;
    const { player, stepId } = event;
    if (stepId === STEP.STAFF_PAID) sell(event, Items.LUNAR_STAFF, STAFF_PRICE);
    else if (stepId === STEP.PIECE_LOST) talks.set(player, { from: talks.get(player)?.from ?? 0, offered: nextLost(player) });
    else if (stepId === STEP.PIECE_PAID) {
      const piece = offered(player);
      if (piece) sell(event, piece.item, piece.price);
    }
  }

  function handleLine(event) {
    if (!hers(event)) return;
    const { player } = event;
    const text = String(event.text ?? "");
    if (text === GREETING && beforeCyrisus(event)) event.skip = true;
    else if (text === LAST_ISLAND_LINE) talks.set(player, { from: 0, offered: -1 });
    else if (text === "I've lost my Lunar [item]." && offered(player)) event.text = text.replace("[item]", offered(player).name);
    else if (text.includes("It will be [number] coins!") && offered(player)) event.text = text.replace("[number]", String(offered(player).price));
  }

  function handleMenu(event) {
    if (!hers(event)) return;
    const { options } = event;
    if (beforeCyrisus(event)) event.select = options.find((option) => option.text === ISLAND_OPTION) ?? null;
    // The transcript sets the staff's "No thanks." one level too high, so the dump leaves it out of the question.
    if (options.length === 1 && options[0].text === PAY_OPTION) {
      event.options = [...options, { text: NO_THANKS, steps: [{ player: NO_THANKS }, { type: "end" }] }];
    }
  }

  function pieceStep() {
    const menu = transcripts()?.[PAGE]?.variants?.[VARIANT]?.find((step) => step.type === "choice");
    return menu?.options.find((option) => option.text === ISLAND_OPTION)?.steps.find((step) => step.id === STEP.PIECE_LOST);
  }

  /** After a piece is bought or turned down she goes on to the next one, or the talk ends. */
  function handleAction(event) {
    if (!hers(event) || !String(event.text ?? "").startsWith(NEXT_PIECE)) return;
    const { player } = event;
    event.handled = true;
    talks.set(player, { from: (talks.get(player)?.offered ?? PIECES.length) + 1, offered: -1 });
    const step = nextLost(player) >= 0 ? pieceStep() : null;
    if (step) event.steps = [step];
    else event.end = true;
  }

  return { variant: { page: PAGE, variant: VARIANT }, answerCondition, handleCondition, handleLine, handleMenu, handleAction };
}

module.exports = { createLunarSales };
