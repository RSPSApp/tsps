"use strict";

// What a boss fighter carries for a trip: its food and potions as its client shows them, the clicks that use
// them, and the bank run that puts back what it set out with. The trip's list is what the player carried when
// the script started; the script never gives itself anything.

const Gear = require("../pvp-fighter/Gear.BotScripts");

const FULL_DOSE = "(4)";
const BOOSTS = Object.freeze({
  melee: { skill: "strength", potions: ["Super combat potion", "Super strength", "Combat potion", "Strength potion"] },
  ranged: { skill: "ranged", potions: ["Bastion potion", "Super ranging potion", "Ranging potion"] },
  magic: { skill: "magic", potions: ["Battlemage potion", "Super magic potion", "Magic potion"] },
});
const RESTORES = Object.freeze(["Prayer potion", "Super restore", "Sanfew serum"]);
/** Drinks a boost again once the level is this close to the unboosted one. */
const BOOST_LEFT = 3;
/** The cure it drinks last: it restores prayer too. */
const SPARED_CURE = "Sanfew serum";
const ANTIFIRE_MARGIN = 10;
const RESTORE_AT_RATIO = 0.3;
/** Eats at the bank below this share of its hitpoints: food of the bank's, so the trip starts with all of its own. */
const WELL_RATIO = 0.8;
const MEAL = 8;
const MEAL_TICKS = 40;

const self = (sdk) => sdk.client.read.self();
const bag = (sdk) => sdk.client.read.inventory(self(sdk));

function use(sdk, slot) {
  if (slot < 0) return false;
  sdk.client.write.useItem(slot, 1);
  return true;
}

const foodCount = (sdk) => bag(sdk).filter((entry) => entry && sdk.data.server.isFood(entry.id)).length;

/** Clicks the first food, if the last bite is down; true when it clicked. */
function eat(sdk) {
  if (sdk.client.queries.onCooldown(self(sdk), "food")) return false;
  return use(sdk, bag(sdk).findIndex((entry) => entry && sdk.data.server.isFood(entry.id)));
}

/** Clicks a dose of the first of these potions it carries; true when it clicked. */
function drink(sdk, potions) {
  if (sdk.client.queries.onCooldown(self(sdk), "potion")) return false;
  const items = bag(sdk);
  for (const potion of potions) {
    const slot = items.findIndex((entry) => entry && sdk.data.server.potionName(entry.id) === potion);
    if (slot >= 0) return use(sdk, slot);
  }
  return false;
}

/** Clicks the first in `order` of the doses it carries whose effect (`sdk.data.db.item`'s `potion`) is `wanted`; that effect, or null. */
function drinkFor(sdk, wanted, order) {
  if (sdk.client.queries.onCooldown(self(sdk), "potion")) return null;
  const doses = bag(sdk).flatMap((entry, slot) => {
    const effect = entry && sdk.data.db.item(entry.id)?.potion;
    return effect && wanted(effect) ? [{ slot, id: entry.id, effect }] : [];
  }).sort(order);
  return doses.length && use(sdk, doses[0].slot) ? doses[0].effect : null;
}

function restorePrayer(sdk) {
  const { prayerPoints, maxPrayerPoints } = sdk.client.read.getPlayer();
  return prayerPoints <= Math.floor(maxPrayerPoints * RESTORE_AT_RATIO) && drink(sdk, RESTORES);
}

function boost(sdk, style) {
  const wanted = BOOSTS[style];
  if (!wanted) return false;
  const read = sdk.client.read;
  if (read.level(self(sdk), wanted.skill) > read.maxLevel(self(sdk), wanted.skill) + BOOST_LEFT) return false;
  return drink(sdk, wanted.potions);
}

/**
 * Keeps the dragonfire potion it carries working: a dose when the last one it drank is about to run out (the client
 * has no timer of its own for a player to read, so the script counts, as a player does). True when it clicked.
 */
function antifire(sdk, memory, tick) {
  if (tick < (memory.antifireUntil ?? -Infinity)) return false;
  // One that stops dragonfire outright first, then the one that lasts longest.
  const drunk = drinkFor(sdk, ({ antifireTicks }) => antifireTicks > 0,
    ({ effect: a }, { effect: b }) => b.superAntifire - a.superAntifire || b.antifireTicks - a.antifireTicks);
  if (!drunk) return false;
  memory.antifireUntil = tick + drunk.antifireTicks - ANTIFIRE_MARGIN;
  return true;
}

/** Drinks a cure while the `poison` varp, which colours the health orb, says it is poisoned; true when it clicked. */
function curePoison(sdk) {
  if (sdk.client.read.getVarp(sdk.data.cache.varp("poison")) <= 0) return false;
  const spared = ({ id }) => Number(sdk.data.server.potionName(id) === SPARED_CURE);
  return drinkFor(sdk, ({ curesPoison }) => curesPoison, (a, b) => spared(a) - spared(b)) !== null;
}

/** Puts back on what was knocked out of its hands or off its body; true when it clicked. */
function wearAgain(sdk, names) {
  const read = sdk.client.read;
  const worn = new Set(read.getEquipment().map((item) => item.name));
  const missing = names.filter((name) => !worn.has(name));
  if (!missing.length) return false;
  const item = read.getInventory().find((held) => missing.includes(held.name));
  if (!item) return false;
  return Gear.equip(sdk, item.id);
}

/** Drops an empty vial it is left with; true when it clicked. */
function dropVial(sdk) {
  const vial = sdk.client.read.getInventory().find((item) => item.name === "Vial");
  if (!vial) return false;
  sdk.client.write.useItem(vial.slot, "Drop");
  return true;
}

/** What the player carries now, by item name: the list a bank run puts back. */
function packed(sdk) {
  const list = new Map();
  for (const item of sdk.client.read.getInventory()) list.set(item.name, (list.get(item.name) ?? 0) + item.count);
  return [...list].map(([name, amount]) => ({ name, amount }));
}

/** Whether all the food it carries is of kinds on this list: other food is another trip's. */
const foodIsFrom = (sdk, list) => sdk.client.read.getInventory()
  .every((item) => !sdk.data.server.isFood(item.id) || list.some(({ name }) => name === item.name));

/** The bank's name for a packed item: itself, or the full potion when that dose is not there. */
function bankName(sdk, name) {
  const inBank = (wanted) => sdk.client.read.getBankItems().some((item) => item.name === wanted);
  if (inBank(name)) return name;
  const full = name.replace(/\(\d\)$/, FULL_DOSE);
  return full !== name && inBank(full) ? full : null;
}

async function openEmpty(sdk) {
  const opened = await sdk.client.actions.openBank();
  if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
  const stored = await sdk.client.actions.depositAll();
  if (!stored.success) throw new Error(`Could not empty the inventory: ${stored.message}`);
}

/** With the bank open and an empty bag: when it came home hurt, eats the trip's food from the bank until it is well. */
async function mealFirst(sdk, list) {
  const { read, actions } = sdk.client;
  const well = () => { const { hitpoints, maxHitpoints } = read.getPlayer(); return hitpoints >= maxHitpoints * WELL_RATIO; };
  if (well()) return;
  const food = read.getBankItems().find((item) => sdk.data.server.isFood(item.id) && list.some(({ name }) => name === item.name));
  if (!food || !(await actions.withdrawItem(food.name, Math.min(MEAL, food.count)))?.success) return;
  await actions.closeBank();
  for (let tick = 0; tick < MEAL_TICKS && !well() && foodCount(sdk) > 0; tick++) {
    eat(sdk);
    await actions.waitForTicks(1);
  }
  await openEmpty(sdk);
}

/** At a bank: puts everything away and takes the trip's list out again. Returns the names that ran short. */
async function restock(sdk, list) {
  const actions = sdk.client.actions;
  await openEmpty(sdk);
  await mealFirst(sdk, list);
  const short = [];
  for (const { name, amount } of list) {
    const from = bankName(sdk, name);
    const taken = from ? await actions.withdrawItem(from, amount) : null;
    if (!taken?.success || (taken.withdrawn ?? amount) < amount) short.push(name);
  }
  await actions.closeBank();
  return short;
}

module.exports = { foodCount, foodIsFrom, eat, curePoison, antifire, wearAgain, dropVial, restorePrayer, boost, packed, restock, bankName };
