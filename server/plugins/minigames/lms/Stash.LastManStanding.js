/**
 * The player's own belongings while they play (Wiki: "any items in the player's possession are
 * temporarily taken away for the duration of the game, and are returned upon leaving the game"):
 * - entering a game saves the inventory, the equipment (with each item's meta), the combat
 *   skills, the spellbook, special and run energy in a saved attribute, then empties both;
 * - leaving one (death, a win, a forfeit) puts everything back as it was;
 * - a player who logs out or whose world stops mid-game gets theirs back on the next login, in
 *   the lobby.
 */
const Common = require("./Common.LastManStanding");
const { createStash, COMBAT_SKILLS } = require("../belongings/Stash.Belongings");

/** Captured: 0 -> 2 as a player steps into a waiting area, 2 -> 0 as their things come back. */
const HOLDING = "holding_inventory_location";
const HOLDING_LMS = 2;

const { save, restore, stashed, clear } = createStash({
  source: Common,
  attribute: Common.ATTRIBUTES.stash,
  onHeld: (player) => Common.varbit(player, HOLDING, HOLDING_LMS),
  onReturned: (player) => Common.varbit(player, HOLDING, 0),
});

/**
 * A save made mid-game (a crash, a restart): their belongings come back as they log in, and they
 * are put in the lobby rather than on an arena copy that no longer exists.
 */
function login({ player }) {
  if (!stashed(player)) return;
  restore(player);
  const [x, y] = Common.pick(Common.data.lobby.afterGame);
  player.moveTo(new Common.core.Location(x, y, 0));
}

/** The Grand Exchange stays shut while the player's things are held: they play with lent ones. */
function exchangeEntry(event) {
  if (stashed(event.player)) event.allow = false;
}

function attachStash(api) {
  api.persistAttribute(Common.ATTRIBUTES.stash, null);
  api.onCustomEvent("grand-exchange:can-open", exchangeEntry);
  api.onPlayerLogin(login);
}

module.exports = { attachStash, save, restore, stashed, clear, COMBAT_SKILLS };
