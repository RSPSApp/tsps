/**
 * The player's own belongings while they play (Wiki: "any items in the player's possession are
 * temporarily taken away for the duration of the game, and are returned upon leaving the game"):
 * - entering a game saves the inventory, the equipment (with each item's meta), the combat
 *   skills, the spellbook, special and run energy in a saved attribute, then empties both;
 * - leaving one (death, a win, a forfeit) puts everything back as it was;
 * - a player who logs out or whose world stops mid-game gets theirs back on the next login, in
 *   the lobby.
 */
const { gone } = require("../../world/ScopedTalks");
const Common = require("./Common.LastManStanding");
const { createStash, closeWindows, itemsOf, COMBAT_SKILLS } = require("../belongings/Stash.Belongings");
const { besideInventory } = require("../../interface/WindowItems");

/** Copied maps lie from here eastwards. */
const FIRST_INSTANCE_X = 8192;
/** Captured: 0 -> 2 as a player steps into a waiting area, 2 -> 0 as their things come back. */
const HOLDING = "holding_inventory_location";
const HOLDING_LMS = 2;

const held = createStash({
  source: Common,
  attribute: Common.ATTRIBUTES.stash,
  onHeld: (player) => Common.varbit(player, HOLDING, HOLDING_LMS),
  onReturned: (player) => Common.varbit(player, HOLDING, 0),
});
const { save, stashed, clear } = held;

/** Adds what fits of `entries` ([id, amount, meta]) to `container` and returns the rest. */
function fit(container, entries) {
  const { Item } = Common.core;
  const left = [];
  for (const [id, amount, meta] of entries) {
    const item = new Item(id, amount, meta ? { ...meta } : null);
    const fits = Math.max(0, Math.min(amount, container.getAddableAmount(item)));
    if (fits > 0) container.add(item.clone().setAmount(fits), false);
    if (fits < amount) left.push([id, amount - fits, meta ?? null]);
  }
  return left;
}

/**
 * What the player came by while waiting, into their inventory. What doesn't fit goes on the floor by them, or at `at`
 * (outside, for a player still in the game's instance); with `later` (a logout, a death) it is saved for `handOver`.
 */
function giveExtra(player, entries, { at = null, later = false } = {}) {
  if (!entries?.length) return;
  const { Item, ItemOnGroundManager } = Common.core;
  const left = fit(player.getInventory(), entries);
  player.getInventory().refreshItems();
  if (left.length === 0) return;
  if (later) {
    player.setAttribute(Common.ATTRIBUTES.owed, [...(player.getAttribute(Common.ATTRIBUTES.owed) ?? []), ...left]);
    return;
  }
  const area = at ? null : player.getPrivateArea();
  for (const [id, amount, meta] of left) {
    ItemOnGroundManager.registerLocation(player, new Item(id, amount, meta ? { ...meta } : null), at ?? player.getLocation().clone(), area);
  }
}

const handingOver = new WeakSet();

/**
 * Gives what is still owed (`giveExtra`'s `later`) from the next tick, once the player stands where it can lie: a
 * respawn has moved them by then, and an instance (Death's Office) takes what lies in it along as they leave. Until
 * then it stays in the saved attribute, so a logout or a crash leaves it for the next login.
 */
function handOver(player) {
  if (handingOver.has(player) || !player.getAttribute(Common.ATTRIBUTES.owed)) return;
  handingOver.add(player);
  Common.every(() => {
    const owed = player.getAttribute(Common.ATTRIBUTES.owed);
    if (!owed || player.hasLeftWorld() || !player.isRegistered()) {
      handingOver.delete(player);
      return false;
    }
    if (gone(player) || stashed(player) || player.getPrivateArea()) return true;
    handingOver.delete(player);
    player.setAttribute(Common.ATTRIBUTES.owed, null);
    giveExtra(player, owed);
    return false;
  });
}

/**
 * Everything back as it was before the game, with what they came by while waiting for it (`options`: giveExtra);
 * nothing to do when nothing is held.
 */
function restore(player, options) {
  const extra = stashed(player)?.extra;
  if (!held.restore(player)) return false;
  giveExtra(player, extra, options);
  return true;
}

/** Whether a player stands where the game left them: on a copy of its island, or in the lobby. */
function whereGamesAre(location) {
  return location.getX() >= FIRST_INSTANCE_X || Common.inBox(location, Common.data.lobby.bounds);
}

/**
 * A save made mid-game (a crash, a restart): their belongings come back as they log in, and they
 * are put in the lobby rather than on an arena copy that no longer exists. Whoever has left there since
 * stays where they are. What they carry that isn't the game's is theirs too.
 */
function login({ player }) {
  if (stashed(player)) {
    const { isLent } = require("./Items.LastManStanding");
    closeWindows(player);
    const beside = besideInventory(player).map((item) => [item.getId(), item.getAmount(), item.getMeta()]);
    const own = [...(stashed(player).extra ?? []), ...[...carried(player), ...beside].filter(([id]) => !isLent(id))];
    held.restore(player); // Before the move, which gives back what is still held.
    if (whereGamesAre(player.getLocation())) {
      const [x, y] = Common.pick(Common.data.lobby.afterGame);
      player.moveTo(new Common.core.Location(x, y, 0));
    }
    giveExtra(player, own);
  }
  handOver(player);
}

/** What the player carries and wears, as the stash holds items. */
function carried(player) {
  return [...itemsOf(player.getInventory()), ...itemsOf(player.getEquipment())].filter(Boolean);
}

/** Puts a waiting player's things aside. Nothing is lent until a game starts, so what they come by meanwhile is theirs. */
function saveWaiting(player) {
  giveBack(player);
  save(player);
  player.setAttribute(Common.ATTRIBUTES.stash, { ...stashed(player), waiting: true });
}

/** Their things put aside as a game starts; whatever they came by while waiting is held with them, as `extra`. */
function saveForGame(player) {
  if (!stashed(player)?.waiting) return save(player);
  closeWindows(player);
  Common.api.emitCustomEvent("belongings:put-aside", { player });
  player.setAttribute(Common.ATTRIBUTES.stash, { ...stashed(player), waiting: false, extra: carried(player) });
  clear(player);
}

/** Everything back. A waiting player also keeps what they carry now (`options`: giveExtra, for what doesn't fit). */
function giveBack(player, options) {
  if (!stashed(player)?.waiting) return restore(player, options);
  closeWindows(player);
  const own = carried(player);
  restore(player);
  giveExtra(player, own, options);
  return true;
}

/** The Grand Exchange stays shut while the player's things are held: they play with lent ones. */
function exchangeEntry(event) {
  if (stashed(event.player)) event.allow = false;
}

/** Shops stay shut while the player's things are held, as the Grand Exchange does. */
function shopsHeld(event) {
  if (!stashed(event.player)) return;
  event.allow = false;
  if ("message" in event) event.message = "You can't open shops here.";
}

function attachStash(api) {
  api.persistAttribute(Common.ATTRIBUTES.stash, null);
  api.persistAttribute(Common.ATTRIBUTES.owed, null);
  api.onCustomEvent("grand-exchange:can-open", exchangeEntry);
  api.onCanShop(shopsHeld);
  api.onCustomEvent("custom-shops:can-open", shopsHeld);
  api.onPlayerLogin(login);
}

module.exports = { attachStash, save, saveWaiting, saveForGame, restore, giveBack, handOver, stashed, clear, fit, COMBAT_SKILLS };
