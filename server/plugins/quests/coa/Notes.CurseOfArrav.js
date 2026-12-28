"use strict";

/**
 * Zemouregal's Mahjarrat notes: Read on both sets, and the bookcases below his fort, which hold the first (The Curse of
 * Arrav). The second is on the storage room's east table in his base (CurseOfArrav.Quest.js).
 *
 * Sources (no recording has either): Wiki "Mahjarrat notes": A-J "is found by searching the bookcases on the eastern wall in
 * the basement of Zemouregal's Fort"; the text in its transcript; the long scroll and its colours in its two pictures.
 *
 * Ours: what the bookcases say, after the table's lines in the quest's transcript; that a player who carries the notes
 * finds no more, as at the table; and for one who sided with the Carnilleans, Hazeel's return showing once they have met
 * him in Secrets of the North ("partial completion" on the Wiki).
 */

const NOTES = require("./data/mahjarrat-notes.json");
const { openLongScroll } = require("../QuestRuntime");
const SOTN = require("../quests/Stages.SecretsOfTheNorth").STAGE;

const INTRO_COLOUR = "000080";
const NAME_COLOUR = "800000";
const FOUND = "You search the bookcase and find some interesting-looking notes";
const NO_ROOM = `${FOUND}, but you don't have enough room to take them.`;
const NOTHING = "You search the bookcase but find nothing.";
const HELPED_CULT = 1;

module.exports = function registerNotes(api) {
  const { DialogueChainBuilder, ItemIdentifiers, ItemStatementDialogue } = api.core;
  const NOTES_A_J = ItemIdentifiers.MAHJARRAT_NOTES_A_J_;
  const BOOKCASES = new Set([50506, 50507]); // four of them, in the fort's tunnels

  function complete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function hazeelReturned(player) {
    if (complete(player, "hazeel_cult") && Number(player.getAttribute("quest.hazeel_cult.side")) === HELPED_CULT) return true;
    const request = { player, key: "secrets_of_the_north", stage: 0 };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage >= SOTN.KHAZARD_SUMMONED;
  }

  const shows = (player, { after }) => !after || (after === "hazeel" ? hazeelReturned(player) : complete(player, after));
  const strike = (text, struck) => (struck ? `<str>${text}</str>` : text);

  function lines(player, { intro, entries }) {
    const paragraphs = [`<col=${INTRO_COLOUR}>${intro}</col>`];
    for (const { name, struck, text } of entries) {
      paragraphs.push(`<col=${NAME_COLOUR}>${strike(name, struck)}</col>`);
      for (const part of text) {
        if (typeof part === "string") paragraphs.push(part);
        else if (shows(player, part)) paragraphs.push(strike(part.text, part.struck));
      }
    }
    return paragraphs.flatMap((paragraph, index) => (index ? ["", paragraph] : [paragraph]));
  }

  const read = (notes) => ({ player }) => openLongScroll(player, notes.title, lines(player, notes));

  function search({ player, objectId }) {
    if (!BOOKCASES.has(objectId)) return false;
    const inventory = player.getInventory();
    if (inventory.getAmount(NOTES_A_J) > 0) {
      player.sendMessage(NOTHING);
      return true;
    }
    const full = inventory.isFull();
    if (!full) inventory.adds(NOTES_A_J, 1);
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, NOTES_A_J, full ? NO_ROOM : `${FOUND}.`)));
    return true;
  }

  api.onItemAction("Mahjarrat notes (a-j)", { Read: read(NOTES["a-j"]) });
  api.onItemAction("Mahjarrat notes (k-z)", { Read: read(NOTES["k-z"]) });
  api.onObjectInteraction("Bookcase", { Search: search });
};
