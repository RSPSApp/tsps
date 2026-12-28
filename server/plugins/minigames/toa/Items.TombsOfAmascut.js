"use strict";

/**
 * Tombs of Amascut reward items: fortifying Masori with Armadylean plates (and chiselling
 * Armadyl armour into them), the arcane sigil on Elidinis' ward, the Thread of Elidinis on a
 * rune pouch, the keris partisan's jewels (Attach, and Dismantle on the jewelled partisans) and
 * the pet's remnants. Tumeken's shadow is
 * plugins/items/TumekensShadow.plugin.js; the ornament kits are data in items/data/ornament-kits.json.
 * Wiki: the plate counts, levels and experience (Armadylean plate; Masori mask (f), body, chaps),
 * the ward (10,000 soul runes, 260 experience in each skill; it dismantles, the runes aren't returned),
 * the thread (75 Crafting, a needle or costume needle). Captured: a remnant on the pet (227/01753
 * tick 2724): OpNpcT with the item, TOA_UNLOCKED_PET_MORPH_*, and the message.
 * The unlocks recorded here (toa:pet-morphs) are what the pet's Metamorphosis menu offers
 * (npcs/pets/TombsOfAmascut.Pets.js).
 */

const Shared = require("./Shared.TombsOfAmascut");
const { holdsHammer } = require("../../items/Hammers");

const ANIMATION = { FORTIFY: 3676, CHISEL: 8833, FUSE: 791 };
const WARD_SOUL_RUNES = 10000;
/** The powered staves' wording for a preset copy (Presets.PvpMode tags them untradeable, unbankable and preset). */
const PRESET_TEXT = "Preset items cannot be used for this.";

/** A preset (or meta-untradeable, unbankable) copy never pays toward a fresh, tradeable item. */
function restricted(item) {
  return !!item && (item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true);
}

/** How many plain copies of `id` the inventory holds. */
function plainAmount(inventory, id) {
  return inventory.getItems().reduce((total, item) => (item?.getId() === id && !restricted(item) ? total + item.getAmount() : total), 0);
}

/** Takes `amount` of `id` from plain copies only, by slot. */
function takePlain(inventory, id, amount) {
  let left = amount;
  inventory.getItems().forEach((item, slot) => {
    if (left <= 0 || item?.getId() !== id || restricted(item)) return;
    const taken = Math.min(left, item.getAmount());
    inventory.deleteAtSlot(slot, taken);
    left -= taken;
  });
}

function ids() {
  return Shared.core().ItemIdentifiers;
}

function level(player, skill) {
  return player.getSkillManager().getCurrentLevel(skill);
}

/** Holds the player for a moment with an animation, then runs `action` if they still can. */
function craft(player, animation, action) {
  const { Animation } = Shared.core();
  player.getMovementQueue().reset();
  player.performAnimation(new Animation(animation));
  Shared.later(player, 2, action);
}

function plural(amount, word) {
  return `${amount.toLocaleString()} ${word}${amount === 1 ? "" : "s"}`;
}

// ------------------------------------------------------------------ Masori and Armadyl

/** Plates per piece and the Crafting experience for fortifying it (Wiki's recipes). */
function masoriPieces() {
  const I = ids();
  return [
    { name: "Masori mask", id: I.MASORI_MASK, fortified: I.MASORI_MASK_F_, plates: 1, xp: 830 },
    { name: "Masori body", id: I.MASORI_BODY, fortified: I.MASORI_BODY_F_, plates: 4, xp: 3320 },
    { name: "Masori chaps", id: I.MASORI_CHAPS, fortified: I.MASORI_CHAPS_F_, plates: 3, xp: 2490 },
  ];
}

function armadylPieces() {
  const I = ids();
  return [
    { name: "Armadyl helmet", id: I.ARMADYL_HELMET, plates: 1, xp: 210 },
    { name: "Armadyl chestplate", id: I.ARMADYL_CHESTPLATE, plates: 4, xp: 840 },
    { name: "Armadyl chainskirt", id: I.ARMADYL_CHAINSKIRT, plates: 3, xp: 630 },
  ];
}

function fortifyMasori(player, piece) {
  const { Skill, Item } = Shared.core();
  const I = ids();
  const inventory = player.getInventory();
  if (level(player, Skill.CRAFTING) < 90) {
    player.sendMessage("You need a Crafting level of 90 to do that.");
    return;
  }
  if (!holdsHammer(Shared.core(), player)) {
    player.sendMessage("You need a hammer to fortify your armour.");
    return;
  }
  if (inventory.getAmount(I.ARMADYLEAN_PLATE) < piece.plates) {
    player.sendMessage(`You need ${plural(piece.plates, "Armadylean plate")} to fortify your ${piece.name}.`);
    return;
  }
  Shared.confirm(player, `Fortify your ${piece.name} with ${plural(piece.plates, "Armadylean plate")}?`, () => {
    craft(player, ANIMATION.FORTIFY, () => {
      if (!inventory.contains(piece.id) || inventory.getAmount(I.ARMADYLEAN_PLATE) < piece.plates) return;
      inventory.deleteNumber(piece.id, 1);
      inventory.deleteNumber(I.ARMADYLEAN_PLATE, piece.plates);
      inventory.addItem(new Item(piece.fortified, 1));
      player.getSkillManager().addExperiences(Skill.CRAFTING, piece.xp);
      player.sendMessage(`You use ${plural(piece.plates, "Armadylean plate")} to fortify your ${piece.name}.`);
    });
  });
}

function breakArmadyl(player, piece) {
  const { Skill, Item } = Shared.core();
  const I = ids();
  const inventory = player.getInventory();
  if (level(player, Skill.CRAFTING) < 90) {
    player.sendMessage("You need a Crafting level of 90 to do that.");
    return;
  }
  Shared.confirm(player, `Break apart your ${piece.name} into ${plural(piece.plates, "Armadylean plate")}?`, () => {
    Shared.options(player, `Really break apart your ${piece.name}?`,
      "No.", () => {},
      "Yes.", () => {
        if (!inventory.contains(piece.id)) return;
        if (!inventory.contains(I.ARMADYLEAN_PLATE) && inventory.getFreeSlots() < 1) {
          player.sendMessage("You don't have enough inventory space.");
          return;
        }
        player.sendMessage("You use your chisel to break the armour down into its base components.");
        craft(player, ANIMATION.CHISEL, () => {
          if (!inventory.contains(piece.id)) return;
          inventory.deleteNumber(piece.id, 1);
          inventory.addItem(new Item(I.ARMADYLEAN_PLATE, piece.plates));
          player.getSkillManager().addExperiences(Skill.CRAFTING, piece.xp);
        });
      });
  });
}

// ------------------------------------------------------------------ Elidinis' ward, the thread, the keris

function fortifyWard({ player }) {
  const { Skill, Item } = Shared.core();
  const I = ids();
  const inventory = player.getInventory();
  if (player.getSkillManager().getMaxLevel(Skill.PRAYER) < 90) {
    player.sendMessage("You need a Prayer level of at least 90 to fortify Elidinis' ward.");
    return true;
  }
  if (level(player, Skill.SMITHING) < 90) {
    player.sendMessage("You need a Smithing level of at least 90 to fortify Elidinis' ward.");
    return true;
  }
  // Only plain soul runes pay: the fortified ward is a fresh, tradeable item.
  if (plainAmount(inventory, I.SOUL_RUNE) < WARD_SOUL_RUNES) {
    player.sendMessage(inventory.getAmount(I.SOUL_RUNE) >= WARD_SOUL_RUNES
      ? PRESET_TEXT
      : "You need at least 10,000 soul runes to fortify Elidinis' ward.");
    return true;
  }
  Shared.confirm(player, "Consume 10,000 soul runes to fortify Elidinis' ward?", () => {
    craft(player, ANIMATION.FUSE, () => {
      if (!inventory.contains(I.ARCANE_SIGIL) || !inventory.contains(I.ELIDINIS_WARD) || plainAmount(inventory, I.SOUL_RUNE) < WARD_SOUL_RUNES) return;
      inventory.deleteNumber(I.ARCANE_SIGIL, 1);
      inventory.deleteNumber(I.ELIDINIS_WARD, 1);
      takePlain(inventory, I.SOUL_RUNE, WARD_SOUL_RUNES);
      inventory.addItem(new Item(I.ELIDINIS_WARD_F_, 1));
      player.getSkillManager().addExperiences(Skill.PRAYER, 260);
      player.getSkillManager().addExperiences(Skill.SMITHING, 260);
      player.sendMessage("You fuse the arcane sigil to Elidinis' ward, returning it to its former glory.");
    });
  });
  return true;
}

function threadRunePouch({ player }) {
  const { Skill, Item } = Shared.core();
  const I = ids();
  const inventory = player.getInventory();
  if (level(player, Skill.CRAFTING) < 75) {
    player.sendMessage("You need a Crafting level of at least 75 to augment your rune pouch.");
    return true;
  }
  if (!inventory.contains(I.NEEDLE) && !inventory.contains(I.COSTUME_NEEDLE)) {
    player.sendMessage("You need a needle to work with the Thread of Elidinis.");
    return true;
  }
  Shared.confirm(player, "Augment your rune pouch?", () => {
    craft(player, ANIMATION.CHISEL, () => {
      const pouch = inventory.getValidItems().find((item) => item.getId() === I.RUNE_POUCH);
      if (!pouch || !inventory.contains(I.THREAD_OF_ELIDINIS)) return;
      inventory.deleteNumber(I.RUNE_POUCH, 1);
      inventory.deleteNumber(I.THREAD_OF_ELIDINIS, 1);
      // A pouch's runes are kept on the player (RunePouch), so the upgraded pouch has them too.
      inventory.addItem(new Item(I.DIVINE_RUNE_POUCH, 1));
      player.sendMessage("You skillfully weave the Thread of Elidinis into the rune pouch and watch as it transforms into something more.");
      Shared.api().emitCustomEvent("items:made", { player, itemId: I.DIVINE_RUNE_POUCH, amount: 1 });
    });
  });
  return true;
}

function kerisJewels() {
  const I = ids();
  return [
    { name: "Eye of the Corruptor", id: I.EYE_OF_THE_CORRUPTOR, partisan: I.KERIS_PARTISAN_OF_CORRUPTION },
    { name: "Breach of the Scarab", id: I.BREACH_OF_THE_SCARAB, partisan: I.KERIS_PARTISAN_OF_BREACHING },
    { name: "Jewel of the Sun", id: I.JEWEL_OF_THE_SUN, partisan: I.KERIS_PARTISAN_OF_THE_SUN },
    { name: "Jewel of Amascut", id: I.JEWEL_OF_AMASCUT, partisan: I.KERIS_PARTISAN_OF_AMASCUT },
  ];
}

/**
 * The jewel goes onto a keris partisan in the inventory, by the jewel's Attach option or by using
 * one on the other. Captured (rsprox 227/01751, 227/01864, Attach on each of the three jewels): the
 * partisan and the jewel go, the jewelled partisan comes, and the line names the jewel as the
 * cache does ("You attach the Eye of the Corruptor to your keris partisan."). Ours: with no
 * partisan in the inventory nothing happens (returns false; no capture of it).
 */
function attachJewel(player, jewel, jewelSlot) {
  const { Item } = Shared.core();
  const I = ids();
  const inventory = player.getInventory();
  const items = inventory.getItems();
  // Only plain copies, as the ward and Masori take them: a preset jewel or partisan never makes a
  // plain jewelled partisan (which Dismantle would split into plain items).
  const plain = (slot, id) => slot >= 0 && items[slot]?.getId() === id && !restricted(items[slot]);
  const jSlot = plain(jewelSlot ?? -1, jewel.id) ? jewelSlot : items.findIndex((item, slot) => plain(slot, jewel.id));
  const pSlot = items.findIndex((item, slot) => plain(slot, I.KERIS_PARTISAN));
  if (jSlot < 0 || pSlot < 0) {
    const held = (id) => items.some((item) => item?.getId() === id);
    if (!held(jewel.id) || !held(I.KERIS_PARTISAN)) return false;
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  // Captured: the jewelled partisan takes the keris partisan's slot (227/01864 tick 1148, 227/01751).
  inventory.setItem(pSlot, new Item(jewel.partisan, 1));
  inventory.deleteAtSlot(jSlot, 1, false);
  inventory.refreshItems();
  player.sendMessage(`You attach the ${jewel.name} to your keris partisan.`);
  return true;
}

/**
 * Dismantle on a jewelled keris partisan: it comes apart into the keris partisan, in its slot, and
 * the jewel. Captured (rsprox 227/01864, Dismantle on the partisans of corruption and of the sun):
 * no message, sound or animation.
 */
function dismantlePartisan({ player, itemId, slot }) {
  const { Item } = Shared.core();
  const I = ids();
  const jewel = kerisJewels().find((entry) => entry.partisan === itemId);
  const inventory = player.getInventory();
  const item = inventory.getItems()[slot];
  if (!jewel || item?.getId() !== itemId) return false;
  if (restricted(item)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }
  // Ours: the room check and its line are the ward's Dismantle below; no capture has a full inventory.
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  inventory.setItem(slot, new Item(I.KERIS_PARTISAN, 1));
  inventory.addItem(new Item(jewel.id, 1));
  inventory.refreshItems();
  return true;
}

/** Wiki: the fortified ward comes apart again; the soul runes don't come back. */
function dismantleWard({ player, slot }) {
  const { Item } = Shared.core();
  const I = ids();
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  inventory.deleteAtSlot(slot, 1, false);
  inventory.addItem(new Item(I.ELIDINIS_WARD, 1));
  inventory.addItem(new Item(I.ARCANE_SIGIL, 1));
  inventory.refreshItems();
  return true;
}

// ------------------------------------------------------------------ the cache of runes

/**
 * Cache of runes (Wiki, as of 25 June 2025): one of death, blood or soul runes, each as likely;
 * 500-1,000 of them 6 times in 10, 1,000-1,500 3 times, and 3,000 once. No recording opens one, so
 * it says and animates nothing.
 */
function openCacheOfRunes({ player, slot }) {
  const { Item } = Shared.core();
  const I = ids();
  const rune = Shared.randomOf([I.DEATH_RUNE, I.BLOOD_RUNE, I.SOUL_RUNE]);
  const roll = Shared.random(0, 9);
  const amount = roll < 6 ? Shared.random(500, 1000) : roll < 9 ? Shared.random(1000, 1500) : 3000;
  const inventory = player.getInventory();
  if (inventory.getAmount(rune) > 2147483647 - amount) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  inventory.deleteAtSlot(slot, 1, false);
  inventory.addItem(new Item(rune, amount));
  inventory.refreshItems();
  return true;
}

// ------------------------------------------------------------------ the pet's remnants

/** TOA_UNLOCKED_PET_MORPH_*: the ancient remnant unlocks both damaged guardians. */
const REMNANTS = {
  "Remnant of Akkha": [14498], "Remnant of Ba-Ba": [14499], "Remnant of Kephri": [14500], "Remnant of Zebak": [14501],
  "Ancient remnant": [14502, 14503],
};
// Every form of the guardian takes a remnant (rsprox 1757 ticks 28912 and 31408, on Zebo 11849).
const GUARDIAN_NPCS = new Set([11812, 11813, 11846, 11847, 11848, 11849, 11850, 11851]);
const ATTR_UNLOCKED = "toa:pet-morphs";

function sendUnlocks({ player }) {
  for (const varbit of player.getAttribute(ATTR_UNLOCKED) ?? []) player.getPacketSender().sendVarbit(varbit, 1);
}

function remnantOnPet(event) {
  // The item-on-NPC event carries the NPC as `target` (PluginItemOnNpcEvent); there is no `npc`.
  const { player, target: npc, itemId, slot } = event;
  const varbits = REMNANTS[Shared.core().ItemDefinition.forId(itemId)?.getName?.()];
  if (!varbits || !GUARDIAN_NPCS.has(npc?.getId?.())) return;
  event.handled = true;
  const unlocked = player.getAttribute(ATTR_UNLOCKED) ?? [];
  if (varbits.every((varbit) => unlocked.includes(varbit))) {
    player.sendMessage("Your pet can already do that.");
    return;
  }
  player.getInventory().deleteAtSlot(slot, 1);
  player.setAttribute(ATTR_UNLOCKED, [...new Set([...unlocked, ...varbits])]);
  sendUnlocks({ player });
  const line = "Congratulations! You've unlocked a new metamorphosis option for your pet.";
  player.sendMessage(line);
  Shared.statement(player, line);
}

// ------------------------------------------------------------------ named wrappers

function useArmadyleanPlate(event) {
  const piece = masoriPieces().find((entry) => entry.id === event.usedItemId || entry.id === event.usedWithItemId);
  if (!piece) return false;
  fortifyMasori(event.player, piece);
  return true;
}

function useChisel(event) {
  const piece = armadylPieces().find((entry) => entry.id === event.usedItemId || entry.id === event.usedWithItemId);
  if (!piece) return false;
  breakArmadyl(event.player, piece);
  return true;
}

function useKerisJewel(event) {
  const jewel = kerisJewels().find((entry) => entry.id === event.usedItemId || entry.id === event.usedWithItemId);
  if (!jewel) return false;
  const jewelSlot = event.usedItemId === jewel.id ? event.usedItemSlot : event.usedWithItemSlot;
  attachJewel(event.player, jewel, jewelSlot);
  return true;
}

function attachOption({ player, itemId, slot }) {
  const jewel = kerisJewels().find((entry) => entry.id === itemId);
  return jewel ? attachJewel(player, jewel, slot) : false;
}

module.exports = function registerTombsItems(api) {
  Shared.bind(api);
  for (const name of ["Masori mask", "Masori body", "Masori chaps"]) api.onItemOnItem("Armadylean plate", name, useArmadyleanPlate);
  for (const name of ["Armadyl helmet", "Armadyl chestplate", "Armadyl chainskirt"]) api.onItemOnItem("Chisel", name, useChisel);
  api.onItemOnItem("Arcane sigil", "Elidinis' ward", fortifyWard);
  api.onItemOnItem("Thread of Elidinis", "Rune pouch", threadRunePouch);
  for (const name of ["Eye of the Corruptor", "Breach of the Scarab", "Jewel of the Sun", "Jewel of Amascut"]) api.onItemOnItem("Keris partisan", name, useKerisJewel);
  for (const name of ["Eye of the Corruptor", "Breach of the Scarab", "Jewel of the Sun", "Jewel of Amascut"]) api.onItemAction(name, { Attach: attachOption });
  for (const name of ["Keris partisan of corruption", "Keris partisan of breaching", "Keris partisan of the sun", "Keris partisan of amascut"]) {
    api.onItemAction(name, { Dismantle: dismantlePartisan });
  }
  api.onItemAction("Elidinis' ward (f)", { Dismantle: dismantleWard });
  api.onItemAction("Cache of runes", { Open: openCacheOfRunes });
  api.onItemOnNpc(remnantOnPet);
  api.onPlayerLogin(sendUnlocks);
  api.persistAttribute(ATTR_UNLOCKED);
};
