"use strict";

/**
 * Blood essence (https://oldschool.runescape.wiki/w/Blood_essence): Activate turns one into the
 * active essence (untradeable, 1,000 charges); only one may be active at a time ("You can only
 * have one active blood essence at a time."). While it is in the inventory, each essence bound into
 * blood runes at an altar has a 50% chance of one extra blood rune, for no experience, and a charge
 * a rune; Check says "Your blood essence has X charges remaining." The bonus adds to the Raiments of
 * the Eye's. The essence is spent at 0 charges ("fully depleted", the league task).
 *
 * Ours: the message when the last charge goes (the Wiki gives none). Not done: guardian essence at
 * the Guardians of the Rift's altars, the Wiki's Ultimate Ironman death rule.
 */

const CHARGES_META = "blood-essence";
const CHARGES = 1000;
const CHANCE = 0.5;
// Local rsprox recording 1000507 (rev 227, Leagues), tick 4537.
const ACTIVATE_SOUND = 146;
const DEPLETED_MESSAGE = "Your blood essence has run out of charges.";

let api;
let core;

const inactiveId = () => core.ItemIdentifiers.BLOOD_ESSENCE;
const activeId = () => core.ItemIdentifiers.BLOOD_ESSENCE_ACTIVE_;

function activeEssence(player) {
  return player.getInventory().getItems().find((item) => item?.getId?.() === activeId()) ?? null;
}

function chargesOf(item) {
  const charges = Number(item?.getMetaValue?.(CHARGES_META)?.charges);
  return Number.isFinite(charges) ? Math.max(0, Math.floor(charges)) : CHARGES;
}

function activate({ player }) {
  // Wiki: only one active; counting banked ownership is inferred (no banked-attempt capture).
  if (core.Bank.owns(player, activeId())) {
    player.sendMessage("You can only have one active blood essence at a time.");
    return;
  }
  const inventory = player.getInventory();
  if (inventory.getAmount(inactiveId()) < 1) return;
  if (inventory.getFreeSlots() < 1 && inventory.getAmount(inactiveId()) > 1) {
    inventory.full();
    return;
  }
  const item = new core.Item(activeId(), 1);
  item.setMetaValue(CHARGES_META, { charges: CHARGES });
  inventory.delete(inactiveId(), 1);
  inventory.add(item, true);
  player.sendMessage("You activate the blood essence.");
  player.getPacketSender().sendSound(ACTIVATE_SOUND, 1, 0);
}

function check({ player, item }) {
  player.sendMessage(`Your blood essence has ${chargesOf(item)} charges remaining.`);
}

/** `{ amount, item }`: the extra blood runes for `essences` bound now (not yet taken from the charges). */
function roll(player, runeId, essences, random = Math.random) {
  const item = runeId === core.ItemIdentifiers.BLOOD_RUNE ? activeEssence(player) : null;
  if (!item || !(essences > 0)) return { amount: 0, item: null };
  let amount = 0;
  const left = chargesOf(item);
  for (let i = 0; i < essences && amount < left; i++) if (random() < CHANCE) amount++;
  return { amount, item };
}

/** Takes the rolled runes' charges; the last one spends the essence. */
function spend(player, rolled) {
  if (!rolled?.item || rolled.amount <= 0) return;
  const remaining = chargesOf(rolled.item) - rolled.amount;
  if (remaining > 0) {
    rolled.item.setMetaValue(CHARGES_META, { charges: remaining });
    return;
  }
  player.getInventory().delete(activeId(), 1);
  player.sendMessage(DEPLETED_MESSAGE);
  api.emitCustomEvent("runecrafting:blood-essence-depleted", { player });
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.onItemAction("Blood essence", { Activate: activate });
  api.onItemAction("Blood essence (active)", { Check: check });
}

module.exports = { attach, roll, spend, chargesOf, CHARGES };
