"use strict";

/**
 * What a singing bowl does with a Blade of Saeldor or Bow of Faerdhinen that is already sung
 * (docs/crystal-singing.md): corrupts it for good, or turns an inactive one back into its enhanced
 * crystal weapon seed. Both need level 82 and Song of the Elves, and give no experience (Wiki).
 *
 * Corrupting is rsprox.net 1159, ticks 179-198: the price beside the weapon and its corrupted form, a
 * question, and on Yes the weapon changes in its slot and the shards go. Reverting asks nothing (Wiki:
 * Enhanced crystal weapon seed).
 *
 * Preset copies, and shards that can't be banked or traded, don't count.
 */
const { defineCrystalWeapon, WEAPONS } = require("../CrystalWeapon");
const { plainAmount, takePlain, restricted } = require("../PoweredStaff");

const LEVEL = 82;
const REVERT_SHARDS = 250;
const PRICE_COLOUR = "ef1020";
/** The song's words, by what was sung. */
const DARK_SONG = "With the help of the crystal bowl, you sing a dark song<br>which corrupts the crystals.";

let core = null;
let weapons = [];

function bind(api) {
  core = api.core;
  const ids = core.ItemIdentifiers;
  // The order the menu lists them in.
  weapons = [WEAPONS.blade(ids), WEAPONS.bow(ids)].map((config) => defineCrystalWeapon(api, config));
}

const shardId = () => core.ItemIdentifiers.CRYSTAL_SHARD;
const seedId = () => core.ItemIdentifiers.ENHANCED_CRYSTAL_WEAPON_SEED;

/** The shards it takes now; `fee` is a singer's share on top, of the price before the weapon's own part. */
function corruptPrice({ weapon, item }, fee) {
  return weapon.corruptionCost(item) + weapon.config.corruptShards * fee;
}

const KINDS = {
  corrupt: { price: corruptPrice, productId: ({ weapon }) => weapon.corruptedId, takes: ({ weapon, item }) => weapon.isWeapon(item.getId()) },
  revert: { price: (_row, fee) => REVERT_SHARDS * (1 + fee), productId: seedId, takes: ({ weapon, item }) => item.getId() === weapon.inactiveId },
};

/** Whether the weapon is still there for it, and the shards are too. */
function possible(player, row, fee) {
  const inventory = player.getInventory();
  return inventory.getItems().includes(row.item) && !restricted(row.item) && row.kind.takes(row)
    && plainAmount(inventory, shardId()) >= row.kind.price(row, fee);
}

/**
 * The menu's rows for the weapons in the inventory: { kind, weapon, item, productId }, one of each product,
 * for the first weapon the shards are enough for. `only`: the item used on the bowl, or null for all.
 */
function rows(player, only, fee) {
  const items = player.getInventory().getItems?.() ?? [];
  const found = [];
  for (const kind of [KINDS.corrupt, KINDS.revert]) {
    for (const weapon of weapons) {
      for (const item of items) {
        if (!item || (only && only !== item && only.getId() !== shardId())) continue;
        const row = { kind, weapon, item };
        if (!possible(player, row, fee)) continue;
        row.productId = kind.productId(row);
        if (!found.some((other) => other.productId === row.productId)) found.push(row);
      }
    }
  }
  return found;
}

const isCorruption = (row) => row.kind === KINDS.corrupt;

/** The recorded price box's words. An inactive weapon isn't "charged" (ours: only charged ones are recorded). */
function priceText(row, fee) {
  const { config } = row.weapon;
  const charged = row.weapon.isCharged(row.item.getId()) ? "charged " : "";
  const price = row.kind.price(row, fee).toLocaleString("en-US");
  const kind = config.chargedName.split(" ")[0].toLowerCase();
  return {
    price: `Corrupting your ${charged}${config.chargedName} will cost <col=${PRICE_COLOUR}>${price} Crystal Shards</col>, any crystal shards `
      + `currently stored in your ${kind} have been used to reduce the cost.`,
    question: `Corrupt your ${charged}${config.chargedName}?`,
  };
}

/** The box with the weapon, its corrupted form and the price, then the question; `sing` runs on Yes. */
function confirmDialogues(api, player, row, fee, sing, firstIndex = 0) {
  const { DoubleItemStatementDialogue, ActionDialogue, ChatTextLayout } = core;
  const text = priceText(row, fee);
  const lines = ChatTextLayout.colouredLines(text.price, ChatTextLayout.WIDTH, ChatTextLayout.FONT_ID);
  return [
    new DoubleItemStatementDialogue(firstIndex, row.item.getId(), row.productId, lines.join("<br>")),
    new ActionDialogue(firstIndex + 1, { execute: () => api.sendMultiChatboxPrompt(player, text.question, "Yes.", sing, "No.", () => {}) }),
  ];
}

/** Does it: the shards go and the weapon changes where it is. False, and nothing taken, if that can't be any more. */
function make(player, row, fee) {
  if (!possible(player, row, fee)) return false;
  const inventory = player.getInventory();
  takePlain(inventory, shardId(), row.kind.price(row, fee));
  if (isCorruption(row)) row.weapon.corrupt(row.item);
  else row.weapon.revert(row.item, row.productId);
  inventory.refreshItems();
  return true;
}

/** The items to hook on the bowl besides the recipes' own. */
const inputNames = () => weapons.flatMap(({ config }) => [config.chargedName, config.inactiveName]);

module.exports = { bind, rows, isCorruption, confirmDialogues, make, inputNames, LEVEL, REVERT_SHARDS, DARK_SONG };
