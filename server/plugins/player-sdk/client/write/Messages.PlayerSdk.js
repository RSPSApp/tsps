"use strict";

// Builds the decoded client messages (ClientProtocol's ClientMessage) a real client sends for a
// click, so the server's own input handling runs exactly as it does for a person. Each builder
// returns a message object and throws a readable error when the click is impossible (no such
// option, an empty slot), naming what is there instead.

const Scene = require("../mirror/Scene.PlayerSdk");

/** The inventory widget (149:0) and the widget op of each cache inventory option (Use is op 5). */
const INVENTORY_GROUP_ID = 149;
const INVENTORY_WIDGET_OPS = [2, 3, 4, 6, 7];
/** The inventory widget id inventory_action carries, as the web client sends it. */
const INVENTORY_ACTION_WIDGET_ID = 3214;
/** Prayer book (group 541): its children map onto prayers in PrayerHandler.prayerIdForChild. */
const PRAYER_GROUP_ID = 541;
/** Combat tab (593): style buttons, auto retaliate and the special attack bar shown since rev 241. */
const COMBAT_GROUP_ID = 593;
// The autocast spell selector (Autocasting.AUTOCAST_INTERFACE) and its spell list.
const AUTOCAST_GROUP_ID = 201;
const EMOTE_GROUP_ID = 216;
const EMOTE_CONTENTS_CHILD = 2;
const AUTOCAST_CONTAINER_CHILD = 1;
const COMBAT_STYLE_CHILDREN = [6, 10, 14, 18];
const COMBAT_SPECIAL_ATTACK_CHILD = 57;
const COMBAT_OFFHAND_SPECIAL_ATTACK_CHILD = 67;
/** Worn equipment tab (387): slot buttons start at child 15, in EquipPacketListener's slot order. */
const EQUIPMENT_GROUP_ID = 387;
const EQUIPMENT_FIRST_CHILD = 15;
const EQUIPMENT_SLOTS = [0, 1, 2, 3, 4, 5, 7, 9, 10, 12, 13];
/** Varps the client transmits when a setting is clicked (NetworkBuilder's varp_transmit). */
const VARP_COMBAT_STYLE = 43;
const VARP_AUTO_RETALIATE = 172;
const VARP_RUN = 173;
/** The player right-click menu: slots the server puts Attack, Trade with and Follow in. */
const PLAYER_OPTIONS = Object.freeze({ attack: 1, trade: 2, "trade with": 2, follow: 3 });
/** A shop's stock widget child and the fixed Buy/Sell amounts. */
const SHOP_STOCK_CHILD = 16;
const SHOP_AMOUNTS = [50, 10, 5, 1];

const lower = (value) => String(value ?? "").toLowerCase();
const widget = (groupId, childId) => ({ widgetId: (groupId << 16) | childId, groupId, childId });

function itemName(core, id) {
  return core.ItemDefinition.forId(id)?.getName?.() ?? `item ${id}`;
}

/** Whether an item is a bank note, which a client draws on a slip of paper. */
function isBankNote(core, id) {
  return core.ItemDefinition.forId(id)?.isNoted?.() === true;
}

let itemIndex = null;
/**
 * Item ids by lower-case name, first unnoted id for each name (cache order), built once on first use.
 * For the Grand Exchange search and other "by name" picks of items the player does not hold.
 */
function itemIdByName(core, name) {
  if (!itemIndex) {
    itemIndex = new Map();
    // Several items share a name (quest and minigame copies: one "Coins" does not stack). The
    // first tradeable one is the item players mean; with none tradeable, the first.
    const { CacheDefinitions } = core;
    const count = CacheDefinitions.getBaseCounts().items;
    const tradeable = new Set();
    for (let id = 0; id < count; id++) {
      if (!CacheDefinitions.hasItem(id)) continue;
      const definition = core.ItemDefinition.forId(id);
      const key = definition?.getName?.()?.toLowerCase();
      if (!key || key === "null" || definition.isNoted?.() || tradeable.has(key)) continue;
      const isTradeable = definition.isTradeable?.() === true;
      if (itemIndex.has(key) && !isTradeable) continue;
      itemIndex.set(key, id);
      if (isTradeable) tradeable.add(key);
    }
  }
  return itemIndex.get(String(name).toLowerCase()) ?? null;
}

/** The option's 1-based click type on an NPC, from its current definition for this player (`definition`: the form the client draws). */
function npcOption(core, npc, option, definition = core.NpcDefinition.forId(npc.typeId ?? npc.id)) {
  // The option list is the NPC type's (the cache), in the form the client draws for the type id it was shown, less the options its
  // enabled-ops byte hides (a downed Colosseum swarm shows no Attack).
  const shown = (definition?.getActions?.() ?? []).map((action, slot) => (Scene.opShown(npc.enabledOps, slot) ? action : null));
  const clickType = shown.findIndex((action) => action && lower(action) === lower(option)) + 1;
  if (!clickType) throw new Error(`NPC has no "${option}" option; options: ${shown.filter(Boolean).join(", ")}`);
  return { type: "npc_option", index: npc.index, clickType };
}

/** A map object's option, sent by label so the server resolves it against the object's definition. */
function objectOption(id, x, y, option) {
  return typeof option === "number"
    ? { type: "object_option", id, x, y, clickType: option }
    : { type: "object_option", id, x, y, action: option };
}

function groundItemOption(itemId, x, y, option = "Take") {
  return typeof option === "number"
    ? { type: "ground_item_action", itemId, x, y, optionIndex: option }
    : { type: "ground_item_action", itemId, x, y, option };
}

/** A player menu option: by name (Attack, Trade with, Follow) or by its 1-based slot. */
/** `offered` (slot to name) is what the server put on this client's player menu: Challenge, Fight... */
function playerOption(index, option, offered = new Map()) {
  const slot = typeof option === "number" ? option
    : PLAYER_OPTIONS[lower(option)] ?? [...offered].find(([, name]) => name && lower(name) === lower(option))?.[0];
  if (!slot) throw new Error(`No player option "${option}"; use Attack, Trade with, Follow, another option the menu shows here, or a slot 1-8`);
  return { type: "player_option", index, option: slot };
}

// The clicks read what the client was sent (the ClientView mirror), never the server's containers.
const clientView = () => require("../mirror/ClientView.PlayerSdk");
const world = () => require("../../core/Core.PlayerSdk").core().World;
const sentItem = (slots, slot) => {
  const item = slots[slot];
  return item && item.id >= 0 && item.amount > 0 ? { id: item.id, amount: item.amount, getId: () => item.id, getAmount: () => item.amount } : null;
};

function inventoryItem(p, slot) {
  const item = sentItem(clientView().clientInventory(p, world()), slot);
  if (!item) throw new Error(`Inventory slot ${slot} is empty`);
  return item;
}

/** An item's cache definition: its inventory options and their submenus. */
const itemType = (core, itemId) => core.CacheDefinitions.getItem(itemId);

/** An item's cache inventory actions (the five right-click slots, empty ones null). */
const inventoryActions = (core, itemId) => itemType(core, itemId)?.inventoryActions ?? [];

/**
 * An inventory option by its label (Eat, Wield, Drop, Bury, ...) or its 1-based number. A client sends the label it shows, and item
 * handlers read it ("Read", "Dig"), so a number is sent with the item's own label; a number the item has no option at goes as it is.
 */
function inventoryOption(p, slot, option) {
  const item = inventoryItem(p, slot);
  const label = typeof option === "number" ? itemType(require("../../core/Core.PlayerSdk").core(), item.getId())?.inventoryActions?.[option - 1] : option;
  return typeof option === "number"
    ? { type: "inventory_action", slot, itemId: item.getId(), widgetId: INVENTORY_ACTION_WIDGET_ID, optionIndex: option, ...(label ? { option: label } : {}) }
    : { type: "inventory_action", slot, itemId: item.getId(), widgetId: INVENTORY_ACTION_WIDGET_ID, option };
}

/**
 * The widget action a client sends for an inventory submenu entry (IF_BUTTON_SUB): the
 * option's inventory widget op and the entry's 1-based index, as ClientProtocol decodes it.
 */
function inventorySubOption(core, itemId, slot, option, subOption) {
  const definition = itemType(core, itemId);
  const index = definition?.inventoryActions?.findIndex((label) => lower(label) === lower(option)) ?? -1;
  const widgetOp = INVENTORY_WIDGET_OPS[index];
  if (widgetOp === undefined) throw new Error(`Item ${itemId} has no inventory option ${option}`);
  const entries = definition.subops?.[index] ?? [];
  const sub = entries.findIndex((label) => lower(label) === lower(subOption));
  if (sub < 0) throw new Error(`${option} has no submenu entry ${subOption} (has: ${entries.filter(Boolean).join(", ")})`);
  return {
    type: "widget_action", ...widget(INVENTORY_GROUP_ID, 0), buttonNum: widgetOp, subOpId: sub + 1, slot, itemId,
  };
}

/** Use the item in `slot` on a target: another slot, an NPC, a loc, a ground item or a player. */
function useItemOn(p, slot, target) {
  const item = inventoryItem(p, slot);
  if (target.kind === "inventory") {
    const other = inventoryItem(p, target.slot);
    return { type: "inventory_use_on", slot, itemId: item.getId(), target: { kind: "inventory", slot: target.slot, itemId: other.getId() } };
  }
  const level = require("../mirror/ClientScene.PlayerSdk").clientScene(require("../../core/Core.PlayerSdk").core(), p).self.z ?? 0; // the plane the client is on
  return {
    type: "inventory_use_on", slot, itemId: item.getId(),
    target: target.kind === "npc" || target.kind === "player"
      ? { kind: target.kind, id: target.index }
      : { kind: target.kind, id: target.id, x: target.x, y: target.y, level },
  };
}

function dropItem(p, slot) {
  return inventoryOption(p, slot, "Drop");
}

/** Remove the item worn in equipment `slot` (EquipPacketListener's slot numbers). */
function unequip(p, equipmentSlot) {
  const position = EQUIPMENT_SLOTS.indexOf(equipmentSlot);
  if (position < 0) throw new Error(`No worn-equipment button for slot ${equipmentSlot}`);
  const item = sentItem(clientView().clientEquipment(p, world()), equipmentSlot);
  if (!item) throw new Error(`Nothing is worn in equipment slot ${equipmentSlot}`);
  return { type: "widget_action", ...widget(EQUIPMENT_GROUP_ID, EQUIPMENT_FIRST_CHILD + position), buttonNum: 1, itemId: item.getId() };
}

/** Remove a worn item from the bank's worn items panel (bankmain wornslot0-13): op 1, while the bank stays open. */
function bankUnequip(core, equipmentSlot, itemId) {
  const position = EQUIPMENT_SLOTS.indexOf(equipmentSlot);
  if (position < 0) throw new Error(`No worn-equipment button for slot ${equipmentSlot}`);
  const { Bank } = core;
  return { type: "widget_action", ...widget(Bank.MAIN_INTERFACE_ID, Bank.WORN_SLOT_FIRST_CHILD + position), buttonNum: 1, itemId };
}

/** The prayer id for a name ("Protect from Melee", "PIETY", "protect_item") or an id. */
function prayerId(core, prayer) {
  if (typeof prayer === "number") return prayer;
  const key = String(prayer).trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const id = core.PrayerHandler[key];
  if (!Number.isInteger(id)) throw new Error(`No prayer named "${prayer}"`);
  return id;
}

function togglePrayer(core, p, prayer) {
  const id = prayerId(core, prayer);
  // Which book the tab shows is what the client was sent: the prayer-book varbit (1 = the Ruinous powers book).
  const book = (clientView().track(p, world()).widgets.vars.varbits[core.PrayerHandler.PRAYERBOOK_VARBIT] ?? 0) === 1;
  const child = core.PrayerHandler.childForPrayer(id, { getAttribute: (key) => key === core.PrayerHandler.RUINOUS_BOOK_ATTRIBUTE && book });
  if (child == null) throw new Error(`"${prayer}" is not in this player's prayer book`);
  return { type: "widget_action", ...widget(PRAYER_GROUP_ID, child), buttonNum: 1 };
}

function specialAttack(offhand = false) {
  return { type: "widget_action", ...widget(COMBAT_GROUP_ID, offhand ? COMBAT_OFFHAND_SPECIAL_ATTACK_CHILD : COMBAT_SPECIAL_ATTACK_CHILD), buttonNum: 1 };
}

/**
 * Autocast a combat spell, as a player sets it: the combat tab's autocast button opens the spell
 * selector (defensive: the defensive one), then the spell's slot in it. Clicks, in order.
 */
function autocast(core, spell, { defensive = false } = {}) {
  const { Autocasting } = core;
  let slot = -1;
  for (let index = 1; index < 64 && slot < 0; index++) if (Autocasting.autocastSpell(index) === spell) slot = index;
  if (slot < 0) throw new Error(`${spell?.spellId?.() ?? spell} cannot be autocast`);
  return [
    { type: "widget_action", ...widget(COMBAT_GROUP_ID, defensive ? 23 : 28), buttonNum: 1 },
    { type: "widget_action", ...widget(AUTOCAST_GROUP_ID, AUTOCAST_CONTAINER_CHILD), slot, buttonNum: 1 },
  ];
}

/** Turn autocast off (the combat tab's autocast spell, clicked). */
function autocastOff() {
  return { type: "widget_action", ...widget(COMBAT_GROUP_ID, 26), buttonNum: 1 };
}

/** Combat style by its slot on the combat tab (0-3), as the style buttons transmit it. */
function combatStyle(slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) throw new Error("Combat style slot must be 0-3");
  return { type: "widget_action", ...widget(COMBAT_GROUP_ID, COMBAT_STYLE_CHILDREN[slot]), buttonNum: 1 };
}

function setRun(on) {
  return { type: "varp_transmit", varpId: VARP_RUN, value: on ? 1 : 0 };
}

/** Auto retaliate: varp 172 is 0 when it is on. */
function setAutoRetaliate(on) {
  return { type: "varp_transmit", varpId: VARP_AUTO_RETALIATE, value: on ? 0 : 1 };
}

function spell(core, name) {
  const found = core.CacheDefinitions.getSpellByName(name) ?? core.CacheDefinitions.getSpellByLooseName?.(name);
  if (!found) throw new Error(`No spell named "${name}" in the cache`);
  return found;
}

/** Cast a spell: on nothing (a teleport, a self-cast), an NPC, a player, a loc, a ground item or an item. */
function castSpell(core, p, name, target) {
  const { widgetId, itemId } = spell(core, name);
  const base = { spellWidget: widgetId, spellChild: -1, spellItemId: itemId };
  if (!target) {
    return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, option: "Cast", itemId };
  }
  switch (target.kind) {
    case "npc": return { type: "spell_on_npc", targetIndex: target.index, ...base };
    case "player": return { type: "spell_on_player", targetIndex: target.index, ...base };
    case "loc": return { type: "spell_on_object", objectId: target.id, x: target.x, y: target.y, ...base };
    case "ground": return { type: "spell_on_ground", groundItemId: target.id, x: target.x, y: target.y, ...base };
    case "inventory": {
      const item = inventoryItem(p, target.slot);
      return {
        type: "widget_target", sourceWidgetId: widgetId, sourceSlot: -1, sourceItemId: itemId ?? -1,
        targetWidgetId: INVENTORY_GROUP_ID << 16, targetSlot: target.slot, targetItemId: item.getId(),
      };
    }
    default: throw new Error(`Cannot cast on a ${target.kind}`);
  }
}

function walk(x, y, run) {
  return { type: "move", worldX: x, worldY: y, modifierFlags: 0, ...(run === undefined ? {} : { run: run === true }) };
}

/** Whether the server runs this chat line as a command, by its own reading (Misc.commandText). */
function typesCommand(text) {
  return require("../../core/Core.PlayerSdk").core().Misc.commandText(text).startsWith("::");
}

function say(text) {
  return { type: "chat", text: String(text), messageType: "public" };
}

function privateMessage(recipient, text) {
  return { type: "private_message", recipient: String(recipient), text: String(text) };
}

function closeModal() {
  return { type: "interface_close" };
}

/** The interface group the client shows in its chatbox (what it was sent to mount there), or 0. */
// The chatbox's modal slot, where a dialogue is mounted (getDialog reads the same one). Other interfaces sit in the chatbox too
// (Tutorial Island's hint box, 263, at 162:567), and a click on the dialogue must not go to them.
const CHATBOX_MODAL_UID = (162 << 16) | 568;

function chatboxGroup(p) {
  let any = 0;
  for (const [groupId, mount] of clientView().track(p, world()).widgets.mounts) {
    if (mount.targetUid === CHATBOX_MODAL_UID) return groupId;
    if (!any && mount.targetUid >>> 16 === 162) any = groupId;
  }
  return any;
}

/** "Click here to continue" on the chatbox dialogue shown now. */
function continueDialogue(p) {
  return { type: "dialogue_continue", widgetId: chatboxGroup(p) << 16, childIndex: -1 };
}

// The skillmulti production list (group 270): item i is child 15 + i, and a click sends the chosen
// quantity itself (1-28), not an op number (PacketSender.CREATION_MENU_*).
const CREATION_MENU_GROUP_ID = 270;
const CREATION_MENU_FIRST_ITEM_COMPONENT = 15;
const CREATION_MENU_MAX_QUANTITY = 28;

/** Make `amount` of item `index` (0-based) from the open production menu. */
function creationMenuPick(index, amount) {
  const quantity = Math.max(1, Math.min(CREATION_MENU_MAX_QUANTITY, Math.floor(amount)));
  return {
    type: "dialogue_continue", widgetId: (CREATION_MENU_GROUP_ID << 16) | (CREATION_MENU_FIRST_ITEM_COMPONENT + index), childIndex: quantity,
  };
}

// The house's furniture menu (poh_furniture_creation): its list is child 2, and a row's click (script 1405) resumes it
// with the row's one-based place in the list (House.Construction selectFurnitureFromInterface).
const FURNITURE_MENU_LIST_COMPONENT = 2;

/** Pick row `slot` (1-based) of the open furniture menu, interface `groupId`. */
function furnitureMenuPick(groupId, slot) {
  return { type: "dialogue_continue", widgetId: (groupId << 16) | FURNITURE_MENU_LIST_COMPONENT, childIndex: slot };
}

// The house's room list (poh_add_room): its list is child 4, and a room's click resumes it with the room's type id (the cache's
// poh_room room_type; House.Construction selectRoomFromInterface).
const ROOM_MENU_LIST_COMPONENT = 4;

/** Pick room type `roomId` from the open room list, interface `groupId`. */
function roomMenuPick(groupId, roomId) {
  return { type: "dialogue_continue", widgetId: (groupId << 16) | ROOM_MENU_LIST_COMPONENT, childIndex: roomId };
}

/** Pick option `index` (0-based) of the open options dialogue, the way its widget expects. */
function chooseDialogueOption(core, p, index) {
  const { MultiChatboxPrompt, OptionDialogue } = core;
  const groupId = chatboxGroup(p);
  return (groupId === (MultiChatboxPrompt.OPTIONS_WIDGET_ID >>> 16) || groupId === (OptionDialogue.OPTIONS_WIDGET_ID >>> 16))
    ? { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }
    : { type: "widget_action", widgetId: groupId << 16, groupId, childId: 0, buttonNum: index + 1 };
}

function enterAmount(amount) {
  return { type: "dialogue_amount", amount };
}

function enterText(value) {
  return { type: "dialogue_input", value: String(value) };
}

/** Click a component: by packed id, or by group and child, with an option number. */
function clickComponent(widgetId, buttonNum = 1, extra = {}) {
  return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum, ...extra };
}

function bankWithdraw(core, slot, itemId, label) {
  const { Bank } = core;
  return {
    type: "widget_action", ...widget(Bank.MAIN_INTERFACE_ID, Bank.ITEMS_CHILD), slot, itemId, buttonNum: 1, option: `Withdraw-${label}`,
  };
}

function bankDeposit(core, slot, itemId, label) {
  const { Bank } = core;
  return {
    type: "widget_action", ...widget(Bank.SIDE_INTERFACE_ID, Bank.SIDE_ITEMS_CHILD), slot, itemId, buttonNum: 1, option: `Deposit-${label}`,
  };
}

/** Wear or Wield on the bank's side panel ("Show worn items"): gear goes on without closing the bank. `slot` is the inventory slot. */
function bankWear(core, slot, itemId, option) {
  const { Bank } = core;
  return { type: "widget_action", ...widget(Bank.SIDE_INTERFACE_ID, Bank.SIDE_WORN_CHILD), slot, itemId, buttonNum: 1, option };
}

/** Eat or Drink on the bank's side panel: op 9 on its inventory, which Bank.consumeFromSide handles. `slot` is the inventory slot. */
function bankConsume(core, slot, itemId, option) {
  const { Bank } = core;
  return {
    type: "widget_action", ...widget(Bank.SIDE_INTERFACE_ID, Bank.SIDE_ITEMS_CHILD), slot, itemId, buttonNum: Bank.SIDE_ITEM_OP, option,
  };
}

function bankDepositInventory(core) {
  const { Bank } = core;
  return { type: "widget_action", ...widget(Bank.MAIN_INTERFACE_ID, Bank.DEPOSIT_INVENTORY_CHILD), buttonNum: 1 };
}

/** One Buy click on shop stock entry `slot` (0-based): 1, 5, 10 or 50. */
function shopBuy(core, slot, itemId, amount) {
  if (!SHOP_AMOUNTS.includes(amount)) throw new Error(`Shops buy 1, 5, 10 or 50 at a time, not ${amount}`);
  const groupId = core.ShopManager.MAIN_INTERFACE_ID;
  return { type: "widget_action", ...widget(groupId, SHOP_STOCK_CHILD), slot: slot + 1, itemId, buttonNum: 1, option: `Buy ${amount}` };
}

function shopSell(core, slot, itemId, amount) {
  if (!SHOP_AMOUNTS.includes(amount)) throw new Error(`Shops sell 1, 5, 10 or 50 at a time, not ${amount}`);
  const groupId = core.ShopManager.SIDE_INTERFACE_ID;
  return { type: "widget_action", ...widget(groupId, 0), slot, itemId, buttonNum: 1, option: `Sell ${amount}` };
}

/** Splits `amount` into the fixed click sizes an interface offers, largest first. The clicks are counted before any is listed. */
function splitClicks(amount, sizes = SHOP_AMOUNTS, max = 50) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error(`An amount is a whole number, not ${amount}`);
  let left = amount;
  const counts = sizes.map((size) => { const clicks = Math.floor(left / size); left -= clicks * size; return clicks; });
  if (left > 0) throw new Error(`${amount} cannot be made of clicks of ${sizes.join(", ")}`);
  const total = counts.reduce((sum, clicks) => sum + clicks, 0);
  if (total > max) throw new Error(`That needs ${total} clicks; use a smaller amount`);
  return sizes.flatMap((size, index) => new Array(counts[index]).fill(size));
}

function tradeAction(action, slot = -1, quantity = 0, itemId) {
  return { type: "trade_action", action, slot, quantity, ...(itemId === undefined ? {} : { itemId }) };
}

function worldEntityOption(index, clickType) {
  return { type: "world_entity_option", index, clickType };
}

function setHeading(heading) {
  return { type: "set_heading", heading: heading & 15 };
}

/**
 * An emote, by its place in the emote tab: the click on its picture, "Perform" or "Loop". The two swap places for an emote whose
 * first option is Loop (`loopFirst` in data.cache.emotes()).
 */
function emote(index, loop = false, loopFirst = false) {
  return { type: "widget_action", ...widget(EMOTE_GROUP_ID, EMOTE_CONTENTS_CHILD), slot: index, buttonNum: Boolean(loop) === loopFirst ? 1 : 2 };
}

function movementInput(seq, dx, dy, rotation, duration, active, running) {
  return { type: "movement_input", seq, dx, dy, rotation, duration, active, running };
}

function inventoryMove(from, to, widgetId) {
  return { type: "inventory_move", from, to, ...(widgetId === undefined ? {} : { widgetId }) };
}

function bankMove(from, to, mode = "swap", tab) {
  if (mode !== "swap" && mode !== "insert") throw new Error(`A bank move is "swap" or "insert", not ${mode}`);
  return { type: "bank_move", from, to, mode, ...(tab === undefined ? {} : { tab }) };
}

function bankDepositEquipment() {
  return { type: "bank_deposit_equipment" };
}

function chatFilter(publicMode, privateMode, tradeMode) {
  return { type: "chat_filter", publicMode, privateMode, tradeMode };
}

function clanChat(text, clanType = 0) {
  return { type: "clan_chat", clanType, text };
}

function clanChannelAction(action, name, value = 0) {
  if (!["kick", "ban", "mute"].includes(action)) throw new Error(`A clan channel action is kick, ban or mute, not ${action}`);
  return { type: "clan_channel_action", action, name, value };
}

function friendsChatAction(action) {
  return { type: "friends_chat_action", action };
}

function reportAbuse(name, ruleId, mute = false) {
  return { type: "report_abuse", name, ruleId, mute };
}

function widgetOpenClose(action, groupId, modal) {
  return { type: "widget", action, groupId, ...(modal === undefined ? {} : { modal }) };
}

function widgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId) {
  return { type: "widget_drag", sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId };
}

function examineNpc(id) {
  return { type: "examine_npc", id };
}

function examineObject(id) {
  return { type: "examine_object", id };
}

function examineWorldEntity(id) {
  return { type: "examine_world_entity", id };
}

function interactionStop() {
  return { type: "interaction_stop" };
}

function face({ rotation, x, y } = {}) {
  return { type: "face", ...(rotation === undefined ? {} : { rotation }), ...(x === undefined ? {} : { x, y }) };
}

function localTrigger(widgetId, childIndex, itemId = -1, opcodeParam = 1, argsData = Buffer.alloc(0)) {
  return { type: "local_trigger", widgetId, childIndex, itemId, opcodeParam, argsData };
}

module.exports = {
  typesCommand,
  movementInput, inventoryMove, bankMove, bankDepositEquipment, chatFilter, clanChat, clanChannelAction, friendsChatAction,
  reportAbuse, widgetOpenClose, widgetDrag, examineNpc, examineObject, examineWorldEntity, interactionStop, face, localTrigger,
  INVENTORY_GROUP_ID, INVENTORY_ACTION_WIDGET_ID, PRAYER_GROUP_ID, COMBAT_GROUP_ID, EQUIPMENT_GROUP_ID,
  EQUIPMENT_SLOTS, VARP_COMBAT_STYLE, VARP_AUTO_RETALIATE, VARP_RUN, PLAYER_OPTIONS, SHOP_AMOUNTS,
  itemName, isBankNote, itemIdByName, npcOption, objectOption, groundItemOption, playerOption, inventoryItem, inventoryOption,
  inventorySubOption, useItemOn, dropItem, unequip, bankUnequip, inventoryActions, prayerId, togglePrayer, specialAttack, combatStyle,
  setRun, setAutoRetaliate, spell, castSpell, autocast, autocastOff, walk, say, privateMessage, closeModal, continueDialogue,
  chooseDialogueOption, creationMenuPick, furnitureMenuPick, roomMenuPick, CREATION_MENU_MAX_QUANTITY, enterAmount, enterText, clickComponent, bankWithdraw, bankDeposit, bankWear, bankConsume,
  bankDepositInventory, shopBuy, shopSell, splitClicks, tradeAction, worldEntityOption, setHeading, emote,
};
