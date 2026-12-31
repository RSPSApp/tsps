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
/** What the Chambers of Xeric has of its own beside these, the strongest first; it lasts no longer than the raid, so it goes before the player's. */
const REVITALISATIONS = Object.freeze(["Revitalisation (+)", "Revitalisation", "Revitalisation (-)"]);
const AIDS = Object.freeze(["Xeric's aid (+)", "Xeric's aid", "Xeric's aid (-)"]);
const RESTORES = Object.freeze([...REVITALISATIONS, "Prayer potion", "Super restore", "Sanfew serum"]);
const HEARTS = Object.freeze(["Saturated heart", "Imbued heart"]);
/** What a brew takes off its own attacks, these give back. */
const REVIVES = Object.freeze([...REVITALISATIONS, "Super restore", "Sanfew serum"]);
const BREWS = Object.freeze([...AIDS, "Saradomin brew"]);
/** What weakens a parasite (The Nightmare's) before it bursts out. */
const PARASITE_CURES = Object.freeze(["Relicym's balm", "Sanfew serum"]);
/** Levels under its own from which it drinks for them. */
const DRAINED_LEVELS = 8;
const ENERGY = Object.freeze(["Stamina potion", "Super energy potion", "Energy potion"]);
/** Run energy (percent) below which it drinks for more, and from which running is worth switching on again. */
const TIRED_ENERGY = 20;
const RUN_FROM_ENERGY = 5;
/** Drinks a boost again once the level is this close to the unboosted one. */
const BOOST_LEFT = 3;
/** The cure it drinks last: it restores prayer too. */
const SPARED_CURE = "Sanfew serum";
const ANTIFIRE_MARGIN = 10;
const RESTORE_AT_RATIO = 0.3;
const SPENT_RATIO = 0.12;
/** It goes for more ammunition with less than this much of what it set out with. */
const AMMO_LEFT_RATIO = 0.2;
/** Eats at the bank below this share of its hitpoints: food of the bank's, so the trip starts with all of its own. */
const WELL_RATIO = 0.8;
const MEAL = 8;
const MEAL_TICKS = 40;
const PACK_SLOTS = 28;
const BANK_REACH = 3;
const BANK_WALK_TICKS = 3000;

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

function restorePrayer(sdk, ratio = RESTORE_AT_RATIO) {
  const { prayerPoints, maxPrayerPoints } = sdk.client.read.getPlayer();
  return prayerPoints <= Math.floor(maxPrayerPoints * ratio) && drink(sdk, RESTORES);
}

/** Drinks a dose of what heals like food does and beside it, for some of its other levels; true when it clicked. */
const brew = (sdk) => drink(sdk, BREWS);
const weakenParasite = (sdk) => drink(sdk, PARASITE_CURES);
const brewsLeft = (sdk) => bag(sdk).filter((entry) => entry && BREWS.includes(sdk.data.server.potionName(entry.id))).length;
const dosesOf = (sdk, potions) => bag(sdk).filter((entry) => entry && potions.includes(sdk.data.server.potionName(entry.id)))
  .reduce((doses, { id }) => doses + Number(sdk.data.db.item(id)?.name.match(/\((\d)\)$/)?.[1] ?? 0), 0);
const brewDoses = (sdk) => dosesOf(sdk, BREWS);

/** Drinks for the levels it fights with once they are well under its own; true when it clicked. */
function restoreLevels(sdk, style, drained = DRAINED_LEVELS) {
  const { read } = sdk.client;
  const skill = BOOSTS[style]?.skill;
  return !!skill && read.level(self(sdk), skill) <= read.maxLevel(self(sdk), skill) - drained && drink(sdk, REVIVES);
}

/**
 * A tick's food and potion of a fight that never lets up: a brew while it is `hurt`, food beside it once `dire`, or what the levels and the prayer
 * need. With no prayer left to protect it a brew heals less than the next blow takes, so that goes first. `keeps`: doses of what lifts its
 * level that it saves for later.
 */
function sustain(sdk, style, hurt, dire, drained, keeps = 0) {
  if (dire) eat(sdk);
  const drank = restorePrayer(sdk, SPENT_RATIO) || (hurt && brew(sdk)) || restoreLevels(sdk, style, drained) || restorePrayer(sdk);
  if (!drank && (keeps === 0 || dosesOf(sdk, BOOSTS[style]?.potions ?? []) > keeps)) boost(sdk, style);
}

/** Has its run on while there is energy for it, and drinks for more once that is below `tired`; true when it drank. */
function keepRunning(sdk, tired = TIRED_ENERGY) {
  const { read, write } = sdk.client;
  const energy = read.runEnergy(self(sdk));
  if (energy >= RUN_FROM_ENERGY && !read.runToggled(self(sdk))) write.setRun(true);
  return energy < tired && drink(sdk, ENERGY);
}

/** Whether what it drank for its own style still lifts it. */
function boosted(sdk, style) {
  const skill = BOOSTS[style]?.skill;
  const { read } = sdk.client;
  return !!skill && read.level(self(sdk), skill) > read.maxLevel(self(sdk), skill) + BOOST_LEFT;
}

function boost(sdk, style) {
  const wanted = BOOSTS[style];
  if (!wanted) return false;
  if (boosted(sdk, style)) return false;
  return (style === "magic" && invigorate(sdk)) || drink(sdk, wanted.potions);
}

/** Uses the heart it carries once that has its power back, as its timer tells the client; true when it clicked. */
function invigorate(sdk) {
  const { read } = sdk.client;
  if (read.getVarbit(sdk.data.cache.varbit("imbued_heart_timer")) > 0) return false;
  return use(sdk, bag(sdk).findIndex((entry) => entry && HEARTS.includes(sdk.data.db.item(entry.id)?.name)));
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

/** An item's name without what tells its charges: a trident is "(full)" until its first cast. */
const uncharged = (name) => name.replace(/ \((?:full|\d+)\)$/, "");

/** Puts back on what was knocked out of its hands or off its body; true when it clicked. */
function wearAgain(sdk, names) {
  const read = sdk.client.read;
  const worn = new Set(read.getEquipment().map((item) => uncharged(item.name)));
  const missing = names.map(uncharged).filter((name) => !worn.has(name));
  if (!missing.length) return false;
  const item = read.getInventory().find((held) => missing.includes(uncharged(held.name)));
  if (!item) return false;
  return Gear.equip(sdk, item.id);
}

/** The powered staff in the bag it can wield (a trident), which casts by itself, without runes. */
const poweredStaff = (sdk) => sdk.client.read.getInventory()
  .find((held) => sdk.data.db.item(held.id)?.weaponInterface === "POWERED_STAFF" && sdk.client.queries.canWear(self(sdk), held.id)) ?? null;

/** Takes in hand the weapon it carries for a style and puts on what goes with it; true while there is something to put on. */
function dressFor(sdk, style) {
  const armed = sdk.client.queries.attackReach(self(sdk)).style === style;
  const weapon = armed ? null : Gear.otherWeapon(sdk, null, [style]) ?? (style === "magic" ? poweredStaff(sdk) : null);
  const drawn = !!weapon && Gear.equip(sdk, weapon.id);
  if (!armed && !weapon) return false;
  return Gear.equipStyleGear(sdk, style) || drawn;
}

/** Which stance to take of two that attack alike: strength first, then accuracy. */
const STANCES = Object.freeze(["aggressive", "accurate", "controlled", "defensive"]);
const ATTACK_TYPES = Object.freeze(["stab", "slash", "crush"]);

/** Sets a melee weapon to the style the boss (by name or id) defends worst against, by its wiki page and the player's own bonuses, and what shoots to rapid; true when it clicked. */
function pickStyle(sdk, npc) {
  const { slot, styles } = sdk.client.queries.getCombatStyle();
  // What shoots, shoots fastest with its rapid (aggressive) style.
  const rapid = styles.every(({ attack }) => attack === "ranged") && styles.find(({ stance }) => stance === "aggressive");
  if (rapid) {
    if (rapid.slot !== slot) sdk.client.write.setCombatStyle(rapid.slot);
    return rapid.slot !== slot;
  }
  const melee = styles.filter((style) => ATTACK_TYPES.includes(style.attack));
  const defence = sdk.data.db.monsters({ npc })[0]?.bonuses?.defence;
  if (!defence || melee.length < styles.length || melee.length < 2) return false;
  const worn = sdk.client.read.getEquipment().map((item) => sdk.data.db.item(item.id)?.bonuses ?? []);
  const hits = ({ attack }) => (worn.reduce((sum, bonuses) => sum + (bonuses[ATTACK_TYPES.indexOf(attack)] ?? 0), 0) + 64) / (defence[attack] + 64);
  const [best] = melee.sort((a, b) => hits(b) - hits(a) || STANCES.indexOf(a.stance) - STANCES.indexOf(b.stance));
  if (best.slot === slot) return false;
  sdk.client.write.setCombatStyle(best.slot);
  return true;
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

/** The ammunition it wears, by name: the stacks among what it has on. */
const wornAmmo = (sdk) => sdk.client.read.getEquipment().filter((item) => item.count > 1).map(({ name, count }) => ({ name, amount: count }));

/** Whether what it set out with to fire is nearly gone. */
function ammoLow(sdk, ammo) {
  const left = new Map(wornAmmo(sdk).map(({ name, amount }) => [name, amount]));
  return ammo.some(({ name, amount }) => (left.get(name) ?? 0) < amount * AMMO_LEFT_RATIO);
}

/** Autocasts the strongest of these spells the player can cast from the staff it wields. */
async function readySpell(sdk, spells) {
  const { queries, read, actions } = sdk.client;
  if (!queries.staffEquipped(self(sdk))) return;
  const spell = spells.find((name) => queries.canCast(self(sdk), name));
  if (spell && read.autocastSpell(self(sdk)) !== spell) await actions.setAutocast(spell);
}

/** Whether the runes for the spell it autocasts have run out. */
function runesOut(sdk) {
  const spell = sdk.client.read.autocastSpell(self(sdk));
  return !!spell && !sdk.client.queries.canCast(self(sdk), spell);
}

/** Takes what was fired of its ammunition out of the open bank and puts it on, while the bag is empty; the bank is open again after. Returns the names that ran short. */
async function refillAmmo(sdk, ammo) {
  const { actions, read } = sdk.client;
  const left = new Map(wornAmmo(sdk).map(({ name, amount }) => [name, amount]));
  const fired = ammo.map(({ name, amount }) => ({ name, missing: amount - (left.get(name) ?? 0) })).filter(({ missing }) => missing > 0);
  const short = [];
  for (const { name, missing } of fired) {
    const taken = await actions.withdrawItem(name, missing);
    if (!taken.success || (taken.withdrawn ?? missing) < missing) short.push(name);
  }
  if (short.length === fired.length) return short;
  await actions.closeBank();
  for (const { name } of fired) {
    const held = read.getInventory().find((item) => item.name === name);
    if (held && Gear.equip(sdk, held.id)) await actions.waitForTicks(1);
  }
  const opened = await actions.openBank();
  if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
  return short;
}

/** The bank's name for a packed item: itself, the full potion when that dose is not there, or what a full one is called once used (a trident's charges). */
function bankName(sdk, name) {
  const inBank = (wanted) => sdk.client.read.getBankItems().some((item) => item.name === wanted);
  if (inBank(name)) return name;
  return [name.replace(/\(\d\)$/, FULL_DOSE), name.replace(/ \(full\)$/, "")].find((other) => other !== name && inBank(other)) ?? null;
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

/** Takes `amount` of an item out. What came into the bag meanwhile (Ava's device draws arrows to it) goes back for the last of it. */
async function takeOut(sdk, list, name, amount) {
  const { read, actions } = sdk.client;
  const taken = await actions.withdrawItem(name, amount);
  const left = amount - (taken.success ? taken.withdrawn ?? amount : 0);
  if (left <= 0) return true;
  const stray = read.getInventory().find((item) => item.name !== name && !list.some((packed) => bankName(sdk, packed.name) === item.name || packed.name === item.name));
  if (!stray || !(await actions.depositItem(stray.name, "all")).success) return false;
  const rest = await actions.withdrawItem(name, left);
  return rest.success && (rest.withdrawn ?? left) >= left;
}

/** At a bank: puts everything away and takes the trip's list out again. With `ammo`, what it fired of that is worn again. Returns the names that ran short. */
async function restock(sdk, list, ammo = []) {
  const actions = sdk.client.actions;
  await openEmpty(sdk);
  await mealFirst(sdk, list);
  const short = await refillAmmo(sdk, ammo);
  for (const { name, amount } of list) {
    const from = bankName(sdk, name);
    if (from && (await takeOut(sdk, list, from, amount))) continue;
    short.push(name);
  }
  await actions.closeBank();
  return short;
}

/**
 * Walks to a bank and takes out the most filling food it holds, as much as the pack has room for but `spare` slots. `first`: what to do
 * with the bank open before that. Returns whether there was any.
 */
async function fetchFood(sdk, { x, y, z }, { spare = 0, first = null } = {}) {
  const { read, actions } = sdk.client;
  const walked = await actions.walkTo(x, y, BANK_REACH, { z, timeoutTicks: BANK_WALK_TICKS });
  if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
  const opened = await actions.openBank();
  if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
  await first?.();
  const heal = ({ id }) => Number(sdk.data.server.foodBite(id)?.food?.heal ?? 0);
  const [food] = read.getBankItems().filter(({ id }) => sdk.data.server.isFood(id)).sort((a, b) => heal(b) - heal(a));
  const room = PACK_SLOTS - spare - read.getInventory().length;
  if (food && room > 0) await actions.withdrawItem(food.name, Math.min(room, food.count));
  await actions.closeBank();
  return Boolean(food);
}

module.exports = { fetchFood, sustain, brew, restoreLevels, readySpell, runesOut, keepRunning, foodCount, foodIsFrom, eat, curePoison, antifire, wearAgain, dressFor, pickStyle, dropVial, restorePrayer, boost, packed, wornAmmo, ammoLow, restock, bankName, brewsLeft, brewDoses, boosted, weakenParasite };
