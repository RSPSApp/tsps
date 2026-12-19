/**
 * Godsword blades (https://oldschool.runescape.wiki/w/Godsword_blade): two different shard
 * pieces are forged together at an anvil (80 Smithing, 100 XP each), shards into pairs and a
 * pair with the last shard into the blade. The blade and a hilt make the godsword, no skill;
 * the hilt can be removed at any time (https://oldschool.runescape.wiki/w/Godswords).
 *
 * Captured (rsprox recs 1515, 1517; docs/smithing.md): Smith (or a piece used on the anvil)
 * opens "You set to work, trying to fix the ancient sword..." with human_smithing, again 3
 * ticks later; 6 ticks in the pieces become the result, shown in an item box "Even for an
 * experienced smith it is not an easy task, but eventually it is done.", with 100 XP.
 */
const Core = require("./Core.Smithing");
const Sessions = require("./Sessions.Smithing");
const { messageBox, itemBox, hasHammer, smithingLevel, hammering } = require("./Common.Smithing");

const LEVEL = 80;
const XP = 100;
const START_MESSAGE = "You set to work, trying to fix the ancient sword...";
const DONE_MESSAGE = "Even for an experienced smith it is not an easy task, but eventually it is done.";
const NEED_TWO_MESSAGE = "You need at least two different Godsword blade pieces in your inventory to reforge them.";
const NO_HAMMER_MESSAGE = "You'll need a hammer if you wish to repair the Godsword.";
const ON_EACH_OTHER_MESSAGE = "Those pieces of the Godsword can't be joined together like that - try forging them on an anvil.";
const RESTRICTED_ITEM_MESSAGE = "Preset items cannot be used for this.";

function restricted(item) {
  const Item = Core.Item;
  return !!item && (item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true);
}

/** The slot of a plain copy of `id`: a preset (untradeable, unbankable) piece never goes into a fresh, tradeable product. */
const plainSlot = (player, id) => player.getInventory().getItems().findIndex((item) => item?.getId() === id && !restricted(item));

/** Each piece and the shards it holds. */
function pieces() {
  const Items = Core.ItemIdentifiers;
  return [
    [Items.GODSWORD_SHARD_1, [1]],
    [Items.GODSWORD_SHARD_2, [2]],
    [Items.GODSWORD_SHARD_3, [3]],
    [Items.GODSWORD_SHARDS_1_2, [1, 2]],
    [Items.GODSWORD_SHARDS_1_3, [1, 3]],
    [Items.GODSWORD_SHARDS_2_3, [2, 3]],
    [Items.GODSWORD_BLADE, [1, 2, 3]],
  ];
}

function hilts() {
  const Items = Core.ItemIdentifiers;
  return new Map([
    [Items.ARMADYL_HILT, Items.ARMADYL_GODSWORD],
    [Items.BANDOS_HILT, Items.BANDOS_GODSWORD],
    [Items.SARADOMIN_HILT, Items.SARADOMIN_GODSWORD],
    [Items.ZAMORAK_HILT, Items.ZAMORAK_GODSWORD],
    [Items.ANCIENT_HILT, Items.ANCIENT_GODSWORD],
  ]);
}

function isPiece(itemId) {
  return pieces().some(([id, shards]) => id === itemId && shards.length < 3);
}

/** The first two carried pieces that hold different shards, and what they forge into. */
function combination(player) {
  const carried = pieces().filter(([id, shards]) => shards.length < 3 && plainSlot(player, id) >= 0);
  for (let i = 0; i < carried.length; i++) {
    for (let j = i + 1; j < carried.length; j++) {
      const shards = [...carried[i][1], ...carried[j][1]].sort();
      if (new Set(shards).size !== shards.length) continue;
      const result = pieces().find(([, held]) => held.join() === shards.join());
      return { from: [carried[i][0], carried[j][0]], into: result[0] };
    }
  }
  return null;
}

function holdsPiece(player) {
  return pieces().some(([id, shards]) => shards.length < 3 && player.getInventory().contains(id));
}

function forge(player) {
  const pair = combination(player);
  if (!pair) {
    const presetOnly = pieces().some(([id, shards]) => shards.length < 3 && player.getInventory().contains(id) && plainSlot(player, id) < 0);
    messageBox(player, presetOnly ? RESTRICTED_ITEM_MESSAGE : NEED_TWO_MESSAGE);
    return;
  }
  if (!hasHammer(player)) {
    messageBox(player, NO_HAMMER_MESSAGE);
    return;
  }
  if (smithingLevel(player) < LEVEL) {
    messageBox(player, `You need a Smithing level of ${LEVEL} to repair the Godsword.`);
    return;
  }
  const animate = () => player.performAnimation(hammering());
  Sessions.timeline(player, "godsword", [
    { at: 0, run: () => { messageBox(player, START_MESSAGE); animate(); } },
    { at: 3, run: animate },
    { at: 6, run: () => finish(player, pair) },
  ]);
}

function finish(player, pair) {
  const inventory = player.getInventory();
  if (!pair.from.every((id) => plainSlot(player, id) >= 0)) return false;
  for (const id of pair.from) inventory.deleteAtSlot(plainSlot(player, id), 1);
  const items = inventory.addWithReceipt(new Core.Item(pair.into, 1));
  player.getSkillManager().addExperiences(Core.Skill.SMITHING, XP);
  itemBox(player, pair.into, DONE_MESSAGE);
  Core.api.emitCustomEvent("smithing:success", { player, skill: Core.Skill.SMITHING, itemId: pair.into, items });
  return true;
}

/** Smith on an anvil: the godsword takes it when the player holds two pieces that fit. */
function smithAtAnvil(player) {
  if (!combination(player)) return false;
  forge(player);
  return true;
}

function useOnAnvil(event) {
  if (!isPiece(event.itemId)) return false;
  event.handled = true;
  forge(event.player);
  return true;
}

function joinByHand(event) {
  const { player, usedItemId: used, usedWithItemId: target } = event;
  const hilt = hilts().get(used) != null ? used : target;
  const other = hilt === used ? target : used;
  const godsword = hilts().get(hilt);
  if (godsword != null && other === Core.ItemIdentifiers.GODSWORD_BLADE) {
    const bladeSlot = plainSlot(player, Core.ItemIdentifiers.GODSWORD_BLADE);
    const hiltSlot = plainSlot(player, hilt);
    if (bladeSlot < 0 || hiltSlot < 0) {
      player.sendMessage(RESTRICTED_ITEM_MESSAGE);
      event.handled = true;
      return;
    }
    const inventory = player.getInventory();
    inventory.deleteAtSlot(bladeSlot, 1);
    inventory.deleteAtSlot(hiltSlot, 1);
    const items = inventory.addWithReceipt(new Core.Item(godsword, 1));
    Core.api.emitCustomEvent("smithing:success", { player, skill: Core.Skill.SMITHING, itemId: godsword, items, source: "assembly" });
    event.handled = true;
    return;
  }
  if (isPiece(used) && isPiece(target)) {
    player.sendMessage(ON_EACH_OTHER_MESSAGE);
    event.handled = true;
  }
}

function finishDismantle(player, item, swordId, hiltId) {
  const inventory = player.getInventory();
  const equipment = player.getEquipment();
  const inventorySlot = inventory.getItems().indexOf(item);
  const equipmentSlot = equipment.getItems().indexOf(item);
  if ((inventorySlot < 0 && equipmentSlot < 0) || item.getId() !== swordId) return;
  if (restricted(item)) {
    player.sendMessage(RESTRICTED_ITEM_MESSAGE);
    return;
  }
  const neededSlots = equipmentSlot < 0 ? 1 : 2;
  if (inventory.getFreeSlots() < neededSlots) {
    player.sendMessage("You don't have enough inventory space to do that.");
    return;
  }
  if (inventorySlot >= 0) {
    item.setId(Core.ItemIdentifiers.GODSWORD_BLADE);
    inventory.addItem(new Core.Item(hiltId, 1));
  } else {
    equipment.deleteAtSlot(equipmentSlot, 1);
    inventory.addItem(new Core.Item(Core.ItemIdentifiers.GODSWORD_BLADE, 1));
    inventory.addItem(new Core.Item(hiltId, 1));
    equipment.refreshItems();
    player.getUpdateFlag().flag(Core.Flag.APPEARANCE);
  }
  inventory.refreshItems();
  player.sendMessage("You dismantle the godsword.");
}

function dismantle({ player, item }) {
  const I = Core.ItemIdentifiers;
  const swordId = item?.getId?.();
  const hiltId = new Map([
    [I.ARMADYL_GODSWORD, I.ARMADYL_HILT],
    [I.BANDOS_GODSWORD, I.BANDOS_HILT],
    [I.SARADOMIN_GODSWORD, I.SARADOMIN_HILT],
    [I.ZAMORAK_GODSWORD, I.ZAMORAK_HILT],
    [I.ANCIENT_GODSWORD, I.ANCIENT_HILT],
  ]).get(swordId);
  if (hiltId == null) return false;
  if (restricted(item)) {
    player.sendMessage(RESTRICTED_ITEM_MESSAGE);
    return true;
  }
  Core.api.sendMultiChatboxPrompt(
    player,
    "Dismantle your godsword?",
    "Yes, dismantle it.",
    () => finishDismantle(player, item, swordId, hiltId),
    "No.",
    () => {},
  );
  return true;
}

module.exports = function attach(api) {
  api.onItemOnItem(joinByHand, { noted: false });
  api.onItemAction("Armadyl godsword", { Dismantle: dismantle });
  api.onItemAction("Bandos godsword", { Dismantle: dismantle });
  api.onItemAction("Saradomin godsword", { Dismantle: dismantle });
  api.onItemAction("Zamorak godsword", { Dismantle: dismantle });
  api.onItemAction("Ancient godsword", { Dismantle: dismantle });
};

Object.assign(module.exports, { smithAtAnvil, useOnAnvil, holdsPiece, dismantle });
