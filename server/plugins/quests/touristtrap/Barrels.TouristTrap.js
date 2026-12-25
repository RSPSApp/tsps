"use strict";

const { ownsAnywhere } = require("../OwnedItems.Quests");
const { Stage, PAGE } = require("./Stages.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");

/**
 * The barrels: an empty one to take, the one the mine cart brought Ana in, and the one the winch hauls up.
 *
 * Recorded (rsprox.com c4d5249a, rev 243): taking one at ticks 16555-16566, in two item boxes; Ana beside the mine cart
 * at 16876-16882 (stage 21) and beside the winch at 17106-17114 (stage 24). Varbit 2808 stays 1 after that.
 */
const FULL_BARREL_ID = 2680;
const EMPTY_BARREL_ID = 2681;
/** The barrel beside the winch: the map's parent, and what it turns into by varbit 2808. */
const WINCH_BARREL_IDS = new Set([18963, 18962]);
/** The barrels unloaded beside the mine cart's west end, among them Ana's. */
const UNLOADED_BARRELS = { minX: 3301, maxX: 3305, minY: 9414, maxY: 9419 };

const ANA_NPC_ID = 4629;
const DEEP_MINE = "the-deeper-mine-";
const FIND_ANA = `${DEEP_MINE}searching-the-full-barrel-by-the-mining-cart-after-sending-ana`;
const WINCH_ANA = "returning-to-the-surface-search-barrel-containing-ana";

const TAKE_BARREL_MESSAGE = "B9QKwA";
const BARREL_TAKEN_MESSAGE = "9zesxn";
const MINE_ANA_MESSAGE = "8u_7h_";
const WINCH_ANA_MESSAGE = "P2hTsY";

function createBarrels(api, { startTranscript, stageOf, advance, giveItem }) {
  const { ItemIdentifiers: Item } = api.core;

  const holds = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const talk = (player, variant) => startTranscript(api, player, ANA_NPC_ID, PAGE, variant);
  /** Hauled up and not yet fetched, or fetched and since lost. */
  const anaByWinch = (player) => stageOf(player) === Stage.ANA_HAULED_UP
    || (stageOf(player) === Stage.ANA_PICKED_UP && !ownsAnywhere(api, player, Item.ANA_IN_A_BARREL));

  const unloaded = (at) => at && at.x >= UNLOADED_BARRELS.minX && at.x <= UNLOADED_BARRELS.maxX
    && at.y >= UNLOADED_BARRELS.minY && at.y <= UNLOADED_BARRELS.maxY;

  function search(event) {
    const { player, objectId, location } = event;
    if (WINCH_BARREL_IDS.has(objectId)) {
      event.handled = true;
      searchByWinch(player);
      return true;
    }
    if (objectId !== FULL_BARREL_ID && objectId !== EMPTY_BARREL_ID) return false;
    event.handled = true;
    const stage = stageOf(player);
    if (stage === Stage.ANA_ON_CART) talk(player, unloaded(location) ? FIND_ANA : `${DEEP_MINE}searching-empty-barrels-by-the-winch-after-sending-ana`);
    else if (objectId === FULL_BARREL_ID) talk(player, `${DEEP_MINE}search-full-barrel`);
    else if (stage === Stage.ANA_ON_LIFT && unloaded(location)) talk(player, `${DEEP_MINE}searching-empty-barrel-by-the-mine-cart`);
    else if (stage >= Stage.GUARD_DISTRACTED) talk(player, `${DEEP_MINE}search-empty-barrel`);
    return true;
  }

  function searchByWinch(player) {
    const stage = stageOf(player);
    if (stage < Stage.ANA_HAULED_UP || stage >= Stage.ANA_ON_CAMP_CART) player.sendMessage("This looks like an interesting mining barrel.");
    else if (anaByWinch(player)) talk(player, WINCH_ANA);
    else player.sendMessage("The barrel is empty.");
  }

  function lookIn(event) {
    const { player, objectId } = event;
    if (WINCH_BARREL_IDS.has(objectId)) player.sendMessage("You look into the barrel and see Ana.");
    else if (objectId === FULL_BARREL_ID || objectId === EMPTY_BARREL_ID) talk(player, `${DEEP_MINE}look-in-${objectId === FULL_BARREL_ID ? "full" : "empty"}-barrel`);
    else return false;
    event.handled = true;
    return true;
  }

  function followMessage(event) {
    if (event.kind !== "message" || event.playing?.page !== PAGE) return;
    const { player, stepId } = event;
    const { variant } = event.playing;
    if (stepId === TAKE_BARREL_MESSAGE) event.box = { items: [Item.BARREL] };
    else if (stepId === BARREL_TAKEN_MESSAGE) {
      if (player.getInventory().getFreeSlots() < 1) {
        player.getInventory().full();
        event.handled = true;
        event.end = true;
        return;
      }
      event.box = { items: [Item.BARREL] };
      event.after = () => { if (!holds(player, Item.BARREL) && !holds(player, Item.ANA_IN_A_BARREL)) giveItem(player, Item.BARREL); };
    } else if (stepId === MINE_ANA_MESSAGE && variant === FIND_ANA) pickUp(event, stageOf(player) === Stage.ANA_ON_CART, Stage.ANA_COLLECTED);
    else if (stepId === WINCH_ANA_MESSAGE && variant === WINCH_ANA) pickUp(event, anaByWinch(player), Stage.ANA_PICKED_UP);
  }

  function pickUp(event, there, stage) {
    if (there && giveItem(event.player, Item.ANA_IN_A_BARREL)) advance(event.player, stage);
    else {
      event.handled = true;
      event.end = true;
    }
  }

  function attach() {
    api.onObjectInteraction("Barrel", { Search: search, "Look-in": lookIn, "Look in": lookIn });
    onTalk(api, "action", followMessage);
  }

  return { attach };
}

module.exports = { createBarrels };
