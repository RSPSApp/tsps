"use strict";

/**
 * The Sorceress's house shelves (21794, four on each floor), searched for the empty beer glasses
 * sq'irkjuice is brewed into.
 *
 * rsprox.net recording 3169 (revision 232, a normal world), four searches at 3319,3137,0: both
 * messages are spam, and the glass comes with the second, three ticks after the first. The first
 * waits out the arrive delay (../../objects/ArriveDelay.js) for a player who walked there (last step
 * tick 128, message tick 130), not for one already on the tile (ticks 215, 221, 227). No animation.
 *
 * Ours: a full backpack gets the usual "You don't have enough inventory space." and no glass;
 * neither source covers it.
 */

const { BEER_GLASS_ID } = require("./Gardens.SorceresssGarden");
const { afterArrival, ignoreInputWhenDue, isDelayed } = require("../../objects/ArriveDelay");

const FIND_DELAY_TICKS = 3;
const SEARCH_MESSAGE = "You search the shelves ...";
const FIND_MESSAGE = "...and among the strange paraphernalia, you find an empty beer glass.";
const FULL_MESSAGE = "You don't have enough inventory space.";

let api;
let core;

/** The house shelves (21794, "Shelves" Search); the name is shared with other content's shelves. */
function isHouseShelves(objectId) {
  return objectId === core.ObjectIdentifiers.SHELVES_75;
}

function spam(player, message) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, message);
}

function findGlass(player) {
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage(FULL_MESSAGE);
    return;
  }
  inventory.add(new core.Item(BEER_GLASS_ID, 1));
  spam(player, FIND_MESSAGE);
}

function searchShelves(event) {
  if (!isHouseShelves(event.objectId)) return false;
  const { player } = event;
  if (!isDelayed(core, player)) afterArrival(core, player, () => startSearch(player));
  return true;
}

/** The first message now, the glass after the search (a step away cancels it; so, ours, does a teleport). */
function startSearch(player) {
  const start = player.getLocation().clone();
  spam(player, SEARCH_MESSAGE);
  api.getTaskManager().submit(new (class extends core.Task {
    constructor() {
      super(FIND_DELAY_TICKS, player.getIndex(), false);
    }
    execute() {
      this.stop();
      // Logout cancels tasks keyed to the Player, not its index: a logged-out searcher gets nothing.
      if (!player.isRegistered() || !player.getLocation().equals(start)) return;
      findGlass(player);
    }
  })());
}

module.exports = function registerShelves(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  ignoreInputWhenDue(api);
  api.onObjectInteraction("Shelves", { Search: searchShelves });
};

module.exports._test = {
  FIND_DELAY_TICKS,
  SEARCH_MESSAGE,
  FIND_MESSAGE,
  searchShelves,
  setShelvesApi(value) {
    api = value;
    core = value.core ?? core;
  },
};
