"use strict";

const { Stage, PAGE } = require("./Stages.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");

/**
 * The way to a Tenti pineapple, up to the plans: the cave guard's wish, Al Shabim's price, and Captain Siad's office.
 *
 * Recorded (rsprox.com c4d5249a, rev 243): the guard at ticks 15378-15434, Al Shabim at 15676-15734, the bookcase at
 * 15835, Captain Siad at 15844-15903 and his chest at 15912-15918.
 */
const AL_SHABIM_NPC_ID = 4637;
const CAPTAIN_SIAD_NPC_ID = 15049;
const BOOKCASE_OBJECT_ID = 2678;
const CHEST_OBJECT_ID = 2677;

const BOOKCASE_VARIANT = "the-quest-for-tenti-s-searching-the-bookcase-by-captain-siad";
const CHEST_VARIANT = "the-quest-for-tenti-s-opening-chest-by-captain-siad";

const WINK_LINE = "I'm sure you get my meaning...";
const DEAL_LINE = "That's great Effendi!";
const KEY_LINE = "Here is a copy of the key that should give you access to the chest.";
const SAILING_LINE = "So, you're interested in sailing?";

const WINK_MESSAGE = "CxRIlB";
const KNOWING_WINK_MESSAGE = "XxLZoc";
const KEY_MESSAGE = "pdpFAf";
const BOOKS_MESSAGE = "_LUeaE";
const LOOKS_UP_MESSAGE = "1lQZhO";
const PERKS_UP_MESSAGE = "tourist-trap-siad-perks-up";
const FLATTERED_MESSAGE = "hUApVP";
const RAMBLES_MESSAGE = "HorYZZ";
const PLANS_MESSAGE = "gSWjhM";
const SIAD_NOT_DISTRACTED_CONDITION = "ZMw0KD";
const SIAD_DISTRACTED_CONDITION = "ji0b8-";
const BOXES = new Set([WINK_MESSAGE, KNOWING_WINK_MESSAGE, PERKS_UP_MESSAGE]);

const PERKS_UP_BOX = "The captain's interest seems to perk up.";
const FLATTERED_BOX = "<col=0000ff>-- The Captain looks flattered. --";
const RAMBLES_BOX = "The captain starts rambling on about his days as a salty sea dog. He<br>looks quite distracted...";

const SEARCHED_BOOKCASE_ATTRIBUTE = "the-tourist-trap:searched-bookcase";
const DISTRACTED_SIAD_ATTRIBUTE = "the-tourist-trap:distracted-siad";

function createTenti(api, { startTranscript, stageOf, advance, giveItem }) {
  const { ItemIdentifiers: Item } = api.core;
  const SAILING_BOOK_ITEM_ID = Item.SAILING_BOOK;

  const holds = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const seenBookcase = (player) => player.getAttribute(SEARCHED_BOOKCASE_ATTRIBUTE) === true;
  const siadDistracted = (player) => player.getAttribute(DISTRACTED_SIAD_ATTRIBUTE) === true;

  function followLine(event) {
    if (event.playing?.page !== PAGE) return;
    const { player, text } = event;
    if (text === WINK_LINE) event.after = () => { if (stageOf(player) >= Stage.SLAVE_CLOTHES) advance(player, Stage.PINEAPPLE_REQUESTED); };
    else if (text === SAILING_LINE) event.steps = [{ type: "message", id: PERKS_UP_MESSAGE, text: PERKS_UP_BOX }];
    // The Wiki has the key before the words; live speaks first.
    else if (text === DEAL_LINE) event.steps = [{ type: "line", speaker: "Al Shabim", text: KEY_LINE, speaker_ids: [AL_SHABIM_NPC_ID], first: true }];
    else if (text === KEY_LINE && !event.step.first) event.skip = true;
  }

  function followMessage(event) {
    if (event.kind !== "message" || event.playing?.page !== PAGE) return;
    const { player, stepId } = event;
    if (BOXES.has(stepId)) event.box = { statement: true };
    else if (stepId === KEY_MESSAGE) giveKey(event);
    else if (stepId === BOOKS_MESSAGE) event.box = { items: [SAILING_BOOK_ITEM_ID] };
    else if (stepId === LOOKS_UP_MESSAGE) event.handled = true; // not on live
    else if (stepId === FLATTERED_MESSAGE) {
      event.text = FLATTERED_BOX;
      event.box = { statement: true };
    } else if (stepId === RAMBLES_MESSAGE) {
      event.text = RAMBLES_BOX;
      event.box = { statement: true };
      if (seenBookcase(player)) player.setAttribute(DISTRACTED_SIAD_ATTRIBUTE, true);
    } else if (stepId === PLANS_MESSAGE) {
      event.box = { items: [Item.TECHNICAL_PLANS] };
      event.after = () => takePlans(player);
    }
  }

  function giveKey(event) {
    const { player } = event;
    if (!holds(player, Item.BEDABIN_KEY) && !giveItem(player, Item.BEDABIN_KEY)) {
      event.handled = true;
      event.end = true;
      return;
    }
    advance(player, Stage.SHABIM_TASK);
    event.box = { items: [Item.BEDABIN_KEY] };
  }

  function takePlans(player) {
    if (holds(player, Item.TECHNICAL_PLANS) || !holds(player, Item.BEDABIN_KEY) || !siadDistracted(player)) return;
    if (giveItem(player, Item.TECHNICAL_PLANS)) advance(player, Stage.HAS_PLANS);
  }

  function searchBookcase(event) {
    const { player, objectId } = event;
    if (objectId !== BOOKCASE_OBJECT_ID) return false;
    event.handled = true;
    if (stageOf(player) < Stage.SHABIM_TASK) return true;
    player.setAttribute(SEARCHED_BOOKCASE_ATTRIBUTE, true);
    startTranscript(api, player, CAPTAIN_SIAD_NPC_ID, PAGE, BOOKCASE_VARIANT);
    return true;
  }

  function openChest(event) {
    const { player, objectId } = event;
    if (objectId !== CHEST_OBJECT_ID) return false;
    event.handled = true;
    if (stageOf(player) < Stage.SHABIM_TASK) return true;
    if (!holds(player, Item.BEDABIN_KEY)) player.sendMessage("This chest needs a key to unlock it.");
    else if (!siadDistracted(player)) player.sendMessage("The captain spots you before you manage to open the chest...");
    else if (holds(player, Item.TECHNICAL_PLANS)) return true;
    // Before the box, which says the plans are out of the chest.
    else if (player.getInventory().getFreeSlots() < 1) player.getInventory().full();
    else startTranscript(api, player, CAPTAIN_SIAD_NPC_ID, PAGE, CHEST_VARIANT, (steps) => steps.at(-1).steps);
    return true;
  }

  function answerCondition({ player, playing, stepId }) {
    if (playing?.page !== PAGE) return null;
    if (stepId === SIAD_DISTRACTED_CONDITION) return siadDistracted(player);
    return stepId === SIAD_NOT_DISTRACTED_CONDITION ? !siadDistracted(player) : null;
  }

  function attach() {
    api.persistAttribute(SEARCHED_BOOKCASE_ATTRIBUTE, false);
    api.persistAttribute(DISTRACTED_SIAD_ATTRIBUTE, false);
    api.onNpcDialogueCondition(answerCondition);
    onTalk(api, "line", followLine);
    onTalk(api, "action", followMessage);
    api.onObjectInteraction("Bookcase", { Search: searchBookcase });
    api.onObjectInteraction("Chest", { Open: openChest });
  }

  return { attach, seenBookcase, siadDistracted };
}

module.exports = { createTenti };
