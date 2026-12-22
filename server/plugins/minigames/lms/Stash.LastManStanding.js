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
const Dragonfire = require("../../combat/DragonfireProtection");

const COMBAT_SKILLS = ["ATTACK", "DEFENCE", "STRENGTH", "HITPOINTS", "RANGED", "PRAYER", "MAGIC"];
/** A divine potion's effect (Potions.plugin.js): when it ends it drops the boosted levels back to their maximums. */
const DIVINE_STATE_ATTRIBUTE = "potions:divine:state";

function itemsOf(container) {
  return container.getItems().map((item) => (item && item.getId() > 0 ? [item.getId(), item.getAmount(), item.getMeta()] : null));
}

function skillsOf(player) {
  const skills = player.getSkillManager();
  return COMBAT_SKILLS.map((name) => {
    const skill = Common.core.Skill[name];
    const index = skill.getIndex();
    return [skills.getCurrentLevel(skill), skills.getMaxLevels(index), skills.skills?.experience?.[index] ?? skills.getExperience(skill)];
  });
}

/** Captured: 0 -> 2 as a player steps into a waiting area, 2 -> 0 as their things come back. */
const HOLDING = "holding_inventory_location";
const HOLDING_LMS = 2;

function stashed(player) {
  return player.getAttribute(Common.ATTRIBUTES.stash) ?? null;
}

/** Closes what is open, so items a window holds (price checker, trade) are back in the inventory. */
function closeWindows(player) {
  if (player.getInterfaceId() > 0) player.getPacketSender().sendInterfaceRemoval();
}

/** Saves everything the game replaces; a second call while one is held keeps the first. */
function save(player) {
  if (stashed(player)) return;
  closeWindows(player);
  // A Spellbook Swap running as they come in ends here, as a save does (PlayerSave): the stash keeps the Lunar book
  // it returns to, and no swap is left to flip the game's book to Lunar or to strand the swapped book after it.
  Common.core.Spell.endSpellbookSwap(player);
  player.setAttribute(Common.ATTRIBUTES.stash, {
    inventory: itemsOf(player.getInventory()),
    equipment: itemsOf(player.getEquipment()),
    skills: skillsOf(player),
    spellbook: spellbookName(player),
    special: player.getSpecialPercentage(),
    run: player.getRunEnergy(),
    timers: timersOf(player),
  });
  clear(player);
  stopTimers(player);
  player.setHasVengeance(false);
  Common.varbit(player, HOLDING, HOLDING_LMS);
}

/**
 * The player's own Tele Block, antifire, poison/venom state, Vengeance cooldown and divine potion effect are put aside
 * with their things, and the game's stopped when they leave: a Tele Block, a Vengeance cooldown or a divine potion from
 * an LMS fight never follows them out, and an antifire from before the game is not carried into it.
 */
function timersOf(player) {
  const combat = player.getCombat();
  return {
    vengeance: player.getVengeanceTimer().secondsRemaining(),
    divine: player.getAttribute(DIVINE_STATE_ATTRIBUTE) ?? null,
    teleblock: combat.getTeleblockTimer().secondsRemaining(),
    fire: combat.getFireImmunityTimer().secondsRemaining(),
    dragonfire: dragonfireOf(player),
    poison: combat.getPoisonClock().finished() ? null : combat.getPoisonClock().snapshot(),
  };
}

/**
 * The antifire itself (tier, label, end time) lives in an attribute the fire timer only mirrors, and is what
 * dragonfire reads first: kept as its tier, label and remaining time, so the game doesn't run it down.
 */
function dragonfireOf(player) {
  const state = player.getAttribute(Dragonfire.ATTR_DRAGONFIRE_STATE);
  if (!state || !Number.isFinite(state.endsAt)) return null;
  const seconds = Math.ceil((state.endsAt - Date.now()) / 1000);
  return seconds > 0 ? { tier: state.tier, label: state.label, seconds } : null;
}

function stopTimers(player) {
  const combat = player.getCombat();
  combat.getTeleblockTimer().stop();
  // The antifire's timer, state and saved tier all go (DragonfireProtection), so none outlives the pause.
  Dragonfire.clearDragonfireProtection(player);
  combat.getPoisonClock().stop();
  player.getVengeanceTimer().stop();
  player.setAttribute(DIVINE_STATE_ATTRIBUTE, null);
  player.getPacketSender().sendEffectTimer?.(0, Common.core.EffectTimer?.TELE_BLOCK);
}

function restoreTimers(player, timers) {
  stopTimers(player);
  if (!timers) return;
  const combat = player.getCombat();
  if (timers.teleblock > 0) {
    combat.getTeleblockTimer().start(timers.teleblock);
    player.getPacketSender().sendEffectTimer?.(timers.teleblock, Common.core.EffectTimer?.TELE_BLOCK);
  }
  if (timers.dragonfire) Dragonfire.setDragonfireProtection(player, timers.dragonfire);
  else if (timers.fire > 0) combat.getFireImmunityTimer().start(timers.fire);
  if (timers.poison) combat.getPoisonClock().restore(timers.poison);
  if (timers.vengeance > 0) player.getVengeanceTimer().start(timers.vengeance);
  if (timers.divine) player.setAttribute(DIVINE_STATE_ATTRIBUTE, timers.divine);
}

function spellbookName(player) {
  const { MagicSpellbook } = Common.core;
  const book = player.getSpellbook();
  return ["NORMAL", "ANCIENT", "LUNAR", "ARCEUUS"].find((name) => MagicSpellbook[name] === book) ?? "NORMAL";
}

function clear(player) {
  player.getInventory().resetItems().refreshItems();
  player.getEquipment().resetItems().refreshItems();
}

function fill(container, items) {
  const { Item } = Common.core;
  items.forEach((entry, slot) => {
    container.setItem(slot, entry ? new Item(entry[0], entry[1], entry[2] ? { ...entry[2] } : null) : new Item(-1, 0));
  });
  container.refreshItems();
}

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

/**
 * Gives what is still owed (`giveExtra`'s `later`) from the next tick, once the player stands where it can lie: a
 * respawn has moved them by then, and an instance (Death's Office) takes what lies in it along as they leave. Until
 * then it stays in the saved attribute, so a logout or a crash leaves it for the next login.
 */
function handOver(player) {
  if (!player.getAttribute(Common.ATTRIBUTES.owed)) return;
  Common.every(() => {
    const owed = player.getAttribute(Common.ATTRIBUTES.owed);
    if (!owed || player.hasLeftWorld()) return false;
    if (stashed(player) || player.getPrivateArea()) return true;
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
  const stash = stashed(player);
  if (!stash) return false;
  // Emptied first: what an open window still holds is the game's, and goes with the rest of its items.
  clear(player);
  closeWindows(player);
  player.setAttribute("inventory:window-items", null); // The same, as a save kept them (PlayerSave).
  const { Skill, MagicSpellbook, Flag, WeaponInterfaceManager, BonusManager, CombatSpecial } = Common.core;
  fill(player.getInventory(), stash.inventory);
  fill(player.getEquipment(), stash.equipment);
  const skills = player.getSkillManager();
  COMBAT_SKILLS.forEach((name, index) => {
    const [level, max, experience] = stash.skills[index] ?? [];
    const skill = Skill[name];
    if (max == null) return;
    skills.setMaxLevels(skill, max, false);
    skills.setExperiences(skill, experience, false);
    skills.setCurrentLevel(skill, level, true);
  });
  const book = MagicSpellbook[stash.spellbook] ?? MagicSpellbook.NORMAL;
  player.setSpellbook(book);
  player.getPacketSender().sendTabInterface(6, book.getInterfaceId());
  player.setSpecialPercentage(stash.special ?? 100);
  CombatSpecial.updateBar(player);
  player.setRunEnergy(stash.run ?? 100);
  player.setHasVengeance(false);
  restoreTimers(player, stash.timers);
  player.setAttribute(Common.ATTRIBUTES.stash, null);
  Common.varbit(player, HOLDING, 0);
  WeaponInterfaceManager.assign(player);
  BonusManager.update(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  giveExtra(player, stash.extra, options);
  return true;
}

/**
 * A save made mid-game (a crash, a restart): their belongings come back as they log in, and they
 * are put in the lobby rather than on an arena copy that no longer exists.
 */
function login({ player }) {
  if (stashed(player)) {
    const [x, y] = Common.pick(Common.data.lobby.afterGame);
    player.moveTo(new Common.core.Location(x, y, 0));
    giveBack(player);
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
