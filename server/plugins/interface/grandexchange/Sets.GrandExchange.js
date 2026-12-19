/** Native itemsets (451) / itemsets_side (430); recipes come from cache enums 1033/1034. */
const SETS = 451;
// itemsets:itemlist, the layer script 822 fills with the set list.
const MAIN_ITEMS = (SETS << 16) | 2;
const SIDE = 430;
// The exchange's own screens, closed when item sets open over them.
const GE_OFFERS = 465;
const GE_COLLECT = 402;
const GE_HISTORY = 383;
const SIDE_ITEMS = SIDE << 16;
const RECIPE_LIST = 1033;
const RECIPE_BY_ITEM = 1034;
const PRESET_TEXT = "Preset items cannot be used for this.";
// Both lists take a click (op 1) and Examine (op 10).
const ITEM_EVENTS = (1 << 1) | (1 << 10);
// The Grand Exchange Clerk's Talk-to: "Can you help me with item sets?"
const SETS_TARGET = "Item Sets";
let api;

function recipe(enumId) {
  const values = api.core.CacheDefinitions.getEnumValues(enumId);
  const set = values.get(-1);
  const pieces = [...values].filter(([key]) => key >= 0).map(([, id]) => id);
  return Number.isInteger(set) && set >= 0 && pieces.length ? { set, pieces } : null;
}

function allowedRecipe(value) {
  return value && (api.core.WorldDefinition.isMembersWorld()
    || !api.core.CacheDefinitions.getItem(value.set).isMembers);
}

function openSets({ player }) {
  if ([SETS, GE_OFFERS, GE_COLLECT, GE_HISTORY].includes(player.getInterfaceId())) player.getPacketSender().sendInterfaceRemoval();
  if (player.busy()) {
    player.sendMessage("Finish what you are doing before opening item sets.");
    return true;
  }
  player.getMovementQueue().reset();
  player.getSkillManager().stopSkillable();
  player.setInterfaceId(SETS);
  player.getPacketSender()
    .sendSubInterface((161 << 16) | 16, SETS, 0)
    .sendSubInterface((161 << 16) | 74, SIDE, 3)
    .sendInterfaceFlagsRange(MAIN_ITEMS, 0, api.core.CacheDefinitions.getEnumValues(RECIPE_LIST).size - 1, ITEM_EVENTS)
    .sendInterfaceFlagsRange(SIDE_ITEMS, 0, player.getInventory().capacity() - 1, ITEM_EVENTS);
  player.getInventory().refreshItems();
  return true;
}

function dialogueAction(action) {
  if (action.action !== "open_interface" || action.target !== SETS_TARGET) return;
  action.handled = true;
  // No current dialogue tells transcript playback to stop here.
  action.player.getDialogueManager().reset();
  action.player.getPacketSender().sendInterfaceRemoval();
  openSets({ player: action.player });
}

function counts(ids) {
  const result = new Map();
  for (const id of ids) result.set(id, (result.get(id) ?? 0) + 1);
  return result;
}

/** Preset (and other untradeable or unbankable) copies keep their restrictions, so they never pack. */
function restricted(item) {
  const { Item } = api.core;
  return item.isPresetItem() || item.getMetaValue(Item.UNTRADEABLE_META) === true
    || item.getMetaValue(Item.UNBANKABLE_META) === true;
}

/** Choose exact allowed copies before simulating the exchange. */
function findInputs(player, ids, onlySlot) {
  const remaining = counts(ids);
  const slots = [];
  let refusal;
  for (const [slot, item] of player.getInventory().getItems().entries()) {
    if (onlySlot !== undefined && slot !== onlySlot) continue;
    const id = item.getId();
    const needed = remaining.get(id);
    if (id < 0 || !needed || item.getAmount() <= 0) continue;
    if (restricted(item)) {
      refusal ??= PRESET_TEXT;
      continue;
    }
    const eligibility = { player, item, source: "item-sets", allow: true };
    api.emitCustomEvent("item:can-consume", eligibility);
    if (eligibility.allow === false) {
      refusal ??= eligibility.message || "That item cannot be used for this.";
      continue;
    }
    const take = Math.min(needed, item.getAmount());
    slots.push([slot, take]);
    if (take === needed) remaining.delete(id);
    else remaining.set(id, needed - take);
    if (remaining.size === 0) break;
  }
  return { slots, remaining, refusal };
}

/** Check the complete result on a copy, then commit once so a full inventory loses nothing. */
function exchange(player, inputs, outputs) {
  const inventory = player.getInventory();
  const next = new api.core.Inventory(player).setItems(inventory.getCopiedItems());
  for (const [slot, amount] of inputs) next.deleteAtSlot(slot, amount, false);
  for (const [id, amount] of counts(outputs)) {
    if (!Number.isInteger(id) || id < 0) return false;
    const item = new api.core.Item(id, amount);
    if (next.getAddableAmount(item) < amount) {
      player.sendMessage("Not enough space in your inventory.");
      return false;
    }
    next.add(item, false);
  }
  inventory.setItems(next.getItems()).refreshItems();
  return true;
}

function pack(event) {
  const { player, slot, itemId } = event;
  if (player.getInterfaceId() !== SETS || !Number.isInteger(slot) || (event.opId ?? event.action) !== 1) return false;
  const enumId = api.core.CacheDefinitions.getEnumValues(RECIPE_LIST).get(slot);
  if (!Number.isInteger(enumId)) return false;
  const value = recipe(enumId);
  if (!allowedRecipe(value) || (itemId !== undefined && itemId !== value.set)) return false;
  const request = { player, allow: true };
  api.emitCustomEvent("item-sets:can-pack", request);
  if (!request.allow) return true;
  const plain = findInputs(player, value.pieces);
  if (!plain.remaining.size) {
    // Stackable components (god pages) produce a noted set in OSRS.
    const set = value.pieces.every((id) => api.core.ItemDefinition.forId(id).isStackable())
      ? api.core.ItemDefinition.forId(value.set).getNoteId() : value.set;
    exchange(player, plain.slots, [set]);
  } else {
    const ids = value.pieces.map((id) => api.core.ItemDefinition.forId(id).getNoteId());
    const noted = findInputs(player, ids);
    if (!noted.remaining.size) exchange(player, noted.slots, [api.core.ItemDefinition.forId(value.set).getNoteId()]);
    else if (plain.refusal || noted.refusal) player.sendMessage(plain.refusal ?? noted.refusal);
    else player.sendMessage(`Contents: ${value.pieces.map((id) => api.core.ItemDefinition.forId(id).getName()).join(", ")}.`);
  }
  return true;
}

function unpack(event) {
  const { player, slot, itemId } = event;
  const inventory = player.getInventory();
  if (player.getInterfaceId() !== SETS || !Number.isInteger(slot) || slot < 0 || slot >= inventory.capacity()
    || (event.opId ?? event.action) !== 1) return false;
  const held = inventory.getItems()[slot];
  if (!held || held.getId() < 0 || held.getAmount() <= 0 || (itemId !== undefined && itemId !== held.getId())) return false;
  const definition = api.core.ItemDefinition.forId(held.getId());
  const enumId = api.core.CacheDefinitions.getEnumValues(RECIPE_BY_ITEM).get(definition.unNote());
  if (!Number.isInteger(enumId)) return false;
  const value = recipe(enumId);
  if (!allowedRecipe(value) || value.set !== definition.unNote()) return false;
  const pieces = definition.isNoted()
    ? value.pieces.map((id) => {
      const note = api.core.ItemDefinition.forId(id).getNoteId();
      return note >= 0 ? note : id;
    }) : value.pieces;
  const input = findInputs(player, [held.getId()], slot);
  if (!input.remaining.size) exchange(player, input.slots, pieces);
  return true;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  api.onNpcInteraction("Grand Exchange Clerk", { Sets: openSets });
  api.onObjectInteraction("Grand Exchange booth", { Sets: openSets });
  api.onInterfaceActionButton(MAIN_ITEMS, pack);
  api.onInterfaceActionButton(SIDE_ITEMS, unpack);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
};
