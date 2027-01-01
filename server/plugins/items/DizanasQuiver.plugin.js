"use strict";
const { PlayerDeathTask } = require("../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const { EquipmentRequirements } = require("../../src/main/typescript/elvarg/game/model/equipment/EquipmentRequirements");

/**
 * Dizana's quiver: its extra ammunition slot, charges and death rules.
 *
 * Wiki ("Dizana's quiver"): a second ammunition slot for arrows or bolts only. The weapon fires
 * the ammo in the normal ammo slot if it can, otherwise the quiver's. "Fill" moves the worn ammo
 * into it; with none worn: "You have nothing in your worn quiver to fill your Dizana's Quiver
 * with."
 *
 * Live: the slot works while the quiver is worn or only carried. Wielding arrows or bolts with a
 * blessing (or anything else that is neither) worn puts them into the quiver and leaves it worn;
 * Swap moves the stored ammo into the ammo slot and the blessing into the backpack.
 *
 * Cache (scripts 5023-5028 on the equipment tab's component 387:28): the slot shows varp 4142
 * (the item, -1 for none) and varp 4141 (the amount) while a quiver (param 1910) is worn or
 * carried. Empty, it offers Fill; filled, Quiver-Remove, Swap and Examine; the gameframe enables
 * those ops (encodeGameframeFlags). The ammo is the player's, kept in those varps, not on the
 * quiver item.
 *
 * Charging (Wiki: 1 sunfire splinter = 1 charge, up to 20,000): charged and blessed quivers add
 * +10 ranged accuracy and +1 ranged strength to arrows and bolts fired from either ammunition
 * slot. A charge is spent on a 1/3 roll; blessed quivers do not spend charges. Uncharging gives
 * the remaining splinters back. Blessing costs the remaining 150,000 splinters (charging counts
 * towards it) and makes the effect permanent. Ava's accumulator (72%) or assembler (80%) can be
 * applied without consuming the device and applies to every quiver on the account.
 */
const { Ammunition, RangedWeapon } = require("../../src/main/typescript/elvarg/game/content/combat/ranged/RangedData");
const { PluginManager } = require("../../src/main/typescript/elvarg/plugins/PluginManager");
const BankCharges = require("./BankCharges");
const { takeInto } = require("./TakeInto");

const VARP = { AMOUNT: 4141, ITEM: 4142 };
const VARBIT_AMMO_SAVE = 9803;
const PARAM_QUIVER = 1910;
/** The quiver slot on the equipment tab, the equipment stats screen and the bank's worn-items view (cache script 5023). */
const SLOT_COMPONENTS = [
  { group: 387, child: 28 },
  { group: 84, child: 56 },
  { group: 12, child: 119 },
];
const OP = { REMOVE: 1, FILL_OR_SWAP: 2, EXAMINE: 10 };
const ATTRIBUTE = "dizanas-quiver";
const CHARGE_META = "dizanas-quiver:charges";
const BLESSING_META = "dizanas-quiver:blessing";
const AVA_ATTRIBUTE = "dizanas-quiver:ava-recovery";
const MAX_AMOUNT = 2147483647;
const MAX_CHARGES = 20000;
const BLESSING_COST = 150000;
/** Perdu's costs, which the killer gets (Wiki: (broken), (mangled)): 270,000 for a quiver, 400,000 blessed, 500,000 mangled. */
const BROKEN_ITEMS = require("./data/broken-items.json");
const repairCostOf = (name) => BROKEN_ITEMS.items.find((entry) => entry.name === name).repairCost;
const REPAIR_COST = repairCostOf("Dizana's quiver");
const BLESSED_REPAIR_COST = repairCostOf("Blessed Dizana's quiver");
const MANGLED_REPAIR_COST = BROKEN_ITEMS.mangledRepairCost;
/** An unlocked quiver above level 20 (Wiki, Dizana's quiver; the blessed one's page only says "a lesser amount"). */
const WILDERNESS_RECLAIM = 9600;
/** Fired ammunition: 20% breaks, the rest lands where the target stood (CombatFactory). */
const BREAK_CHANCE = 20;
const RANGED_ATTACK = 4;
const RANGED_STRENGTH = 11;
const SUNFIRE_ATTACK = 10;
const SUNFIRE_STRENGTH = 1;
const COINS = 995;
const QUIVER_AMMO_SOUND = 2244;
const BLESS_ANIMATION = 645;
const BLESS_SOUND = { id: 2655, delay: 15 };
/** Settings > Gameplay > "Ammo-picking behaviour" (setting 305, `take_ammo_toggle`). */
const AMMO_PICKUP_VARBIT = 5697;

/** Cache interface 592 (`dizanas_quiver`), opened in the side panel (`toplevel_osrs_stretch:sidemodal`). */
const QUIVER_INTERFACE = 592;
const QUIVER_COMPONENT = { CHARGES: 9, AMMO_SLOT: 11 };
const QUIVER_UID = (component) => (QUIVER_INTERFACE << 16) | component;
const SIDE_MODAL_UID = (161 << 16) | 74;

const AVA_RECOVERY = [
  ["AVAS_ACCUMULATOR", 72],
  ["AVAS_ACCUMULATOR_2", 72],
  ["ACCUMULATOR_MAX_CAPE", 72],
  ["ACCUMULATOR_MAX_CAPE_2", 72],
  ["RANGING_CAPE", 72],
  ["RANGING_CAPE_2", 72],
  ["RANGING_CAPE_T_", 72],
  ["RANGING_CAPE_T__2", 72],
  ["AVAS_ASSEMBLER", 80],
  ["AVAS_ASSEMBLER_2", 80],
  ["AVAS_ASSEMBLER_L_", 80],
  ["MASORI_ASSEMBLER", 80],
  ["MASORI_ASSEMBLER_2", 80],
  ["MASORI_ASSEMBLER_L_", 80],
  ["ASSEMBLER_MAX_CAPE", 80],
  ["ASSEMBLER_MAX_CAPE_2", 80],
  ["ASSEMBLER_MAX_CAPE_L_", 80],
  ["MASORI_ASSEMBLER_MAX_CAPE", 80],
  ["MASORI_ASSEMBLER_MAX_CAPE_2", 80],
  ["MASORI_ASSEMBLER_MAX_CAPE_L_", 80],
];

const QUIVER_NAMES = [
  "Dizana's quiver (uncharged)",
  "Dizana's quiver (l) (uncharged)",
  "Dizana's quiver",
  "Dizana's quiver (l)",
  "Blessed Dizana's quiver",
  "Blessed Dizana's quiver (l)",
];
const MAX_CAPE_NAMES = [
  "Dizana's max cape",
  "Dizana's max cape (l)",
];

let pluginApi = null;
/** Set while this plugin asks the can-equip rules itself, so wieldIntoQuiver does not answer. */
let askingEquipRules = false;

function core() {
  return pluginApi.core;
}

function itemIdentifiers() {
  return core().ItemIdentifiers;
}

function stageOf(itemId) {
  const I = itemIdentifiers();
  if (itemId === I.DIZANAS_QUIVER_UNCHARGED_ || itemId === I.DIZANAS_QUIVER_L_UNCHARGED_) return "uncharged";
  if (itemId === I.DIZANAS_QUIVER || itemId === I.DIZANAS_QUIVER_L_) return "charged";
  if (itemId === I.BLESSED_DIZANAS_QUIVER || itemId === I.BLESSED_DIZANAS_QUIVER_L_) return "blessed";
  return null;
}

/**
 * The stage of a worn quiver. Dizana's max cape "retains the perks of the blessed Dizana's
 * quiver" (Wiki), so it is one while worn; the cape's own death rules stay with broken-items.json, its stored
 * ammo's with maxCapeDeathAmmo.
 */
function wornStageOf(itemId) {
  const I = itemIdentifiers();
  if (itemId === I.DIZANAS_MAX_CAPE || itemId === I.DIZANAS_MAX_CAPE_L_) return "blessed";
  return stageOf(itemId);
}

function isLocked(itemId) {
  const I = itemIdentifiers();
  return itemId === I.DIZANAS_QUIVER_L_UNCHARGED_ || itemId === I.DIZANAS_QUIVER_L_ || itemId === I.BLESSED_DIZANAS_QUIVER_L_;
}

function idFor(stage, locked = false) {
  const I = itemIdentifiers();
  if (stage === "uncharged") return locked ? I.DIZANAS_QUIVER_L_UNCHARGED_ : I.DIZANAS_QUIVER_UNCHARGED_;
  if (stage === "charged") return locked ? I.DIZANAS_QUIVER_L_ : I.DIZANAS_QUIVER;
  return locked ? I.BLESSED_DIZANAS_QUIVER_L_ : I.BLESSED_DIZANAS_QUIVER;
}

function brokenIdFor(itemId) {
  const I = itemIdentifiers();
  if (itemId === I.BLESSED_DIZANAS_QUIVER_L_) return I.BLESSED_DIZANAS_QUIVER_L_BROKEN_;
  if (itemId === I.BLESSED_DIZANAS_QUIVER) return I.BLESSED_DIZANAS_QUIVER_BROKEN_;
  if (itemId === I.DIZANAS_QUIVER_L_) return I.DIZANAS_QUIVER_L_BROKEN_;
  if (itemId === I.DIZANAS_QUIVER_L_UNCHARGED_) return I.DIZANAS_QUIVER_L_BROKEN_;
  return I.DIZANAS_QUIVER_BROKEN_;
}

function mangledIdFor(itemId) {
  const I = itemIdentifiers();
  return itemId === I.BLESSED_DIZANAS_QUIVER_L_ ? I.BLESSED_DIZANAS_QUIVER_L_MANGLED_ : I.DIZANAS_QUIVER_L_MANGLED_;
}

// ------------------------------------------------------------------ the stored ammo

/** { id, amount } of the quiver's ammo, or null. */
function stored(player) {
  const value = player.getAttribute(ATTRIBUTE);
  return value && Number(value.id) > 0 && Number(value.amount) > 0 ? { id: Number(value.id), amount: Number(value.amount) } : null;
}

function store(player, ammo) {
  player.setAttribute(ATTRIBUTE, ammo && ammo.amount > 0 ? { id: ammo.id, amount: ammo.amount } : null);
  sendSlot(player);
  pluginApi.getBonusManager().update(player);
}

/**
 * The equipment screens redraw their stat lines on an equipment change. After a click only: a shot
 * stores too, and must not announce a change of equipment.
 */
function redrawStats(player) {
  player.getEquipment().refreshItems();
}

/** The equipment tab draws the slot from these; an empty quiver is -1, not item 0. */
function sendSlot(player) {
  const ammo = stored(player);
  player.getPacketSender()
    .sendConfig(VARP.AMOUNT, ammo ? ammo.amount : 0)
    .sendConfig(VARP.ITEM, ammo ? ammo.id : -1);
}

// ------------------------------------------------------------------ what counts

function isQuiver(itemId) {
  if (!(itemId > 0)) return false;
  return Number(core().CacheDefinitions.getItem(itemId)?.params?.get?.(PARAM_QUIVER) ?? 0) > 0;
}

function wornQuiverItem(player) {
  const item = player.getEquipment().getItems()[core().Equipment.CAPE_SLOT];
  return item && wornStageOf(item.getId()) ? item : null;
}

function wornQuiver(player) {
  return wornQuiverItem(player) != null;
}

/** The quiver worn, else one in the backpack. */
function heldQuiverItem(player) {
  return wornQuiverItem(player)
    ?? (player.getInventory().getItems?.() ?? []).find((item) => wornStageOf(item?.getId?.()))
    ?? null;
}

/**
 * Arrows and bolts only, the mith grapple among them: no javelins, atlatl darts or blessings (Wiki).
 * Only what can be worn in the ammo slot reaches here; whether a weapon can fire it is the weapon's
 * business.
 */
function isArrowOrBolt(itemId) {
  if (isThrownAmmo(itemId)) return false;
  return /\barrows?\b|\bbolts?\b|bolt rack|\bbrutal\b|\bgrapple\b/i.test(name(itemId));
}

/** Ammo-slot ammunition the quiver won't take (Wiki). */
function isThrownAmmo(itemId) {
  return /javelin|dart/i.test(name(itemId));
}

/**
 * The quiver's ammo when the weapon fires it: a quiver is worn, the weapon draws from an ammo
 * slot, the worn ammo doesn't fit it and the quiver's does (Wiki: the ammo slot first).
 */
function firedAmmunition(player) {
  const ammo = stored(player);
  if (!ammo || !wornQuiver(player)) return null;
  const { Equipment } = core();
  const weaponId = player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.() ?? -1;
  const weapon = RangedWeapon.getFor(player);
  if (!weapon || RangedWeapon.getSelfAmmo(weaponId)) return null;
  const fits = (itemId) => {
    const data = Ammunition.getForItem(itemId);
    return data != null && weapon.getAmmunitionData().includes(data);
  };
  const worn = player.getEquipment().getItems()[Equipment.AMMUNITION_SLOT];
  if (worn && worn.getId() > 0 && worn.getAmount() > 0 && fits(worn.getId())) return null;
  return fits(ammo.id) ? Ammunition.getForItem(ammo.id) : null;
}

/** The arrow/bolt the current shot would fire, from the ammo slot first (Wiki). */
function activeAmmoId(player) {
  const fired = firedAmmunition(player);
  if (fired) return stored(player)?.id ?? -1;
  const weaponId = player.getEquipment().getItems()[core().Equipment.WEAPON_SLOT]?.getId?.() ?? -1;
  const weapon = RangedWeapon.getFor(player);
  if (!weapon || RangedWeapon.getSelfAmmo(weaponId)) return -1;
  const worn = wornAmmo(player);
  return worn && isArrowOrBolt(worn.getId()) ? worn.getId() : -1;
}

// ------------------------------------------------------------------ charges

function itemCharges(item) {
  if (!item) return 0;
  if (stageOf(item.getId()) === "blessed") return MAX_CHARGES;
  const saved = Number(item.getMetaValue?.(CHARGE_META));
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : 0;
}

function setItemCharges(item, charges) {
  item.setMetaValue(CHARGE_META, Math.max(0, Math.min(MAX_CHARGES, Math.floor(charges))));
}

function blessingProgress(item) {
  const saved = Number(item?.getMetaValue?.(BLESSING_META));
  return Number.isFinite(saved) ? Math.max(0, Math.min(BLESSING_COST, Math.floor(saved))) : 0;
}

/** The box beside an item, its text also going to the chat (mesbox), as live shows the quiver's charge lines. */
function itemBox(player, itemId, text, then = null) {
  const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue, EndDialogue } = core();
  const chain = new DialogueChainBuilder();
  chain.add(new ItemStatementDialogue(0, itemId, text));
  chain.add(then ? new ActionDialogue(1, { execute: then }) : new EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

/** A prompt can sit open while the items change: only a quiver still held may be acted on. */
function stillHeld(player, item) {
  return [player.getInventory(), player.getEquipment()].some((container) => container.getItems().includes(item));
}

/** Whether the wearer may use the quiver at all: its own Ranged requirement. */
function meetsQuiverLevel(player, quiverItem) {
  return EquipmentRequirements.getUnmet(player, core().ItemDefinition.forId(quiverItem.getId())) == null;
}

function chargeWithSplinters(event) {
  const quiverItem = [event.usedItem, event.usedWithItem].find((item) => stageOf(item?.getId?.()));
  const other = quiverItem === event.usedItem ? event.usedWithItem : event.usedItem;
  if (!quiverItem || Number(other?.getId?.()) !== itemIdentifiers().SUNFIRE_SPLINTERS) return false;
  const { player } = event;
  event.handled = true;
  if (!meetsQuiverLevel(player, quiverItem)) {
    player.sendMessage("You need 75 Ranged to use Dizana's quiver.");
    return true;
  }
  const left = MAX_CHARGES - itemCharges(quiverItem);
  if (left <= 0) {
    itemBox(player, quiverItem.getId(), "Dizana's quiver is already fully charged.");
    return true;
  }
  const most = Math.min(left, other.getAmount());
  player.setEnteredAmountAction({ execute: (count) => addCharges(player, quiverItem, count) });
  player.getPacketSender().sendEnterAmountPrompt(`How many charges do you wish to add to Dizana's quiver? (0 - ${most.toLocaleString("en-US")})`);
  return true;
}

function addCharges(player, quiverItem, wanted) {
  const stage = stageOf(quiverItem.getId());
  if (!stage || stage === "blessed" || !stillHeld(player, quiverItem)) return;
  const splinters = itemIdentifiers().SUNFIRE_SPLINTERS;
  const used = Math.min(Math.floor(Number(wanted) || 0), MAX_CHARGES - itemCharges(quiverItem), player.getInventory().getAmount(splinters));
  if (used < 1) return;
  player.getInventory().deleteNumber(splinters, used);
  setItemCharges(quiverItem, itemCharges(quiverItem) + used);
  quiverItem.setId(idFor("charged", isLocked(quiverItem.getId())));
  quiverItem.setMetaValue(BLESSING_META, Math.min(BLESSING_COST, blessingProgress(quiverItem) + used));
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  itemBox(player, quiverItem.getId(), `You use ${used.toLocaleString("en-US")} Sunfire splinter${used === 1 ? "" : "s"} to charge Dizana's quiver. It now has <col=ff0000>${itemCharges(quiverItem).toLocaleString("en-US")}</col> charges.`);
}

function canTakeSplinters(player, amount) {
  const { Item } = core();
  return !(amount > 0) || player.getInventory().getAddableAmount(new Item(itemIdentifiers().SUNFIRE_SPLINTERS, amount)) >= amount;
}

function refuseFullInventory(player) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core();
  const chain = new DialogueChainBuilder();
  chain.add(new StatementDialogue(0, "You don't have enough inventory space to do that."));
  chain.add(new EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

function uncharge({ player, item }) {
  if (stageOf(item?.getId?.()) !== "charged") return false;
  if (!canTakeSplinters(player, itemCharges(item))) {
    refuseFullInventory(player);
    return true;
  }
  pluginApi.sendMultiChatboxPrompt(player, "Uncharge Dizana's Quiver?", "Yes.", () => removeCharges(player, item), "No.", () => {});
  return true;
}

function removeCharges(player, item) {
  if (stageOf(item.getId()) !== "charged" || !stillHeld(player, item)) return;
  const amount = itemCharges(item);
  if (!canTakeSplinters(player, amount)) {
    refuseFullInventory(player);
    return;
  }
  const inventory = player.getInventory();
  if (amount > 0) inventory.adds(itemIdentifiers().SUNFIRE_SPLINTERS, amount);
  item.setId(idFor("uncharged", isLocked(item.getId())));
  setItemCharges(item, 0);
  item.setMetaValue(BLESSING_META, undefined);
  inventory.refreshItems();
  player.getEquipment().refreshItems();
  itemBox(player, item.getId(), `You fully uncharge Dizana's Quiver, regaining ${amount.toLocaleString("en-US")} sunfire splinter${amount === 1 ? "" : "s"} in the process.`);
}

function blessingCost(item) {
  return Math.max(0, BLESSING_COST - blessingProgress(item));
}

function hasBlessingSplinters(player, item) {
  return player.getInventory().getAmount(itemIdentifiers().SUNFIRE_SPLINTERS) >= blessingCost(item);
}

function blessAtShrine(event) {
  const { player, item } = event;
  if (!stageOf(item?.getId?.())) return false;
  event.handled = true;
  if (stageOf(item.getId()) === "blessed") {
    player.sendMessage("Dizana's quiver is already blessed.");
    return true;
  }
  if (!hasBlessingSplinters(player, item)) {
    itemBox(player, item.getId(), `The Shrine of Ralos doesn't respond to the ${name(item.getId())}. Sunfire splinters are required to bless Dizana's Quiver.`);
    return true;
  }
  itemBox(player, item.getId(), `Blessing Dizana's Quiver will cost ${blessingCost(item).toLocaleString("en-US")} sunfire splinters. Once blessed it will no longer need to be charged.`, () => askToBless(player, item));
  return true;
}

function askToBless(player, item) {
  pluginApi.sendMultiChatboxPrompt(player, "Bless Dizana's Quiver?<br>You will NOT be able to get your splinters back.",
    "No.", () => {}, "Yes.", () => bless(player, item));
}

function bless(player, item) {
  const stage = stageOf(item.getId());
  if (!stage || stage === "blessed" || !stillHeld(player, item) || !hasBlessingSplinters(player, item)) return;
  const { Animation } = core();
  const before = name(item.getId());
  player.getInventory().deleteNumber(itemIdentifiers().SUNFIRE_SPLINTERS, blessingCost(item));
  item.setId(idFor("blessed", isLocked(item.getId())));
  item.setMetaValue(BLESSING_META, BLESSING_COST);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
  player.performAnimation(new Animation(BLESS_ANIMATION));
  player.getPacketSender().sendSound(BLESS_SOUND.id, 1, BLESS_SOUND.delay);
  itemBox(player, item.getId(), `You bless ${before}, allowing it to not need charges.`);
}

/** The quiver's saving tier: the applied Ava's device, or content's ("dizanas-quiver:ava-recovery" { player, recovery }, a league). */
function savingTier(player) {
  const request = { player, recovery: Number(player.getAttribute?.(AVA_ATTRIBUTE)) || 0 };
  pluginApi?.emitCustomEvent?.("dizanas-quiver:ava-recovery", request);
  return request.recovery;
}

function sendAvaVarbit(player) {
  const tier = savingTier(player);
  const value = tier >= 80 ? 2 : tier >= 72 ? 1 : 0;
  player.getPacketSender?.()?.sendVarbit?.(VARBIT_AMMO_SAVE, value);
}

function upgradeWithAva(event) {
  const { player } = event;
  const quiverItem = [event.usedItem, event.usedWithItem].find((item) => wornStageOf(item?.getId?.()));
  const other = quiverItem === event.usedItem ? event.usedWithItem : event.usedItem;
  if (!quiverItem || !other) return false;
  const tier = AVA_RECOVERY.find(([name]) => itemIdentifiers()[name] === other.getId())?.[1];
  if (!tier) return false;
  const current = Number(player.getAttribute(AVA_ATTRIBUTE)) || 0;
  player.setAttribute(AVA_ATTRIBUTE, Math.max(current, tier));
  sendAvaVarbit(player);
  player.getInventory().refreshItems();
  player.sendMessage("You apply Ava's ammunition-saving effect to Dizana's quiver.");
  event.handled = true;
  return true;
}

function fillCharges(event) {
  const { item } = event;
  if (stageOf(item?.getId?.()) !== "charged") return;
  setItemCharges(item, MAX_CHARGES);
  event.handled = true;
}


function ammoSound(player) {
  player.getPacketSender().sendSound?.(QUIVER_AMMO_SOUND, 1, 0);
}

/** What keeps two stacks of one id apart: preset, untradeable and other item metadata. */
function sameState(stack, other) {
  return JSON.stringify(stack.getMeta?.() ?? null) === JSON.stringify(other.getMeta?.() ?? null);
}

/** The backpack slot of the stack that was used: that object, or (equipping passes a copy) one just like it. */
function slotOfStack(player, item) {
  const items = player.getInventory().getItems();
  const slot = items.indexOf(item);
  if (slot >= 0) return slot;
  return items.findIndex((held) => held.getId() === item.getId() && held.getAmount() === item.getAmount() && sameState(held, item));
}

/**
 * Moves the stack in backpack slot `slot` into the quiver, and no other stack of that id; different ammo
 * already there comes back out, into that slot when `intoSlot` asks and it joins no stack.
 */
function moveIntoQuiver(player, slot, { intoSlot = false } = {}) {
  const { ChatType, Item } = core();
  const inventory = player.getInventory();
  const stack = inventory.getItems()[slot];
  const id = stack.getId();
  const amount = stack.getAmount();
  const ammo = stored(player);
  if (ammo && ammo.id !== id) {
    const returned = new Item(ammo.id, ammo.amount);
    // The whole stack leaves, so its slot is free for the old ammo unless that joins a stack already held.
    const joins = inventory.getItems().some((held) => held.getId() === ammo.id && sameState(held, returned));
    if (joins && inventory.getAddableAmount(returned) < ammo.amount) {
      player.sendMessage("You don't have enough inventory space to do that.");
      return;
    }
    inventory.deleteAtSlot(slot, amount, false);
    if (!joins && intoSlot && inventory.setItem) inventory.setItem(slot, returned);
    else inventory.adds(ammo.id, ammo.amount);
    inventory.refreshItems();
    store(player, { id, amount });
    redrawStats(player);
    ammoSound(player);
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You swap some ammo into Dizana's Quiver.");
    return;
  }
  const moved = Math.min(amount, MAX_AMOUNT - (ammo?.amount ?? 0));
  if (moved <= 0) {
    player.sendMessage("Your quiver cannot hold any more of that ammunition.");
    return;
  }
  inventory.deleteAtSlot(slot, moved, false);
  inventory.refreshItems();
  store(player, { id, amount: (ammo?.amount ?? 0) + moved });
  redrawStats(player);
  ammoSound(player);
  player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You put the ammo into Dizana's Quiver.");
}

function fillFromInventory(event) {
  const { player } = event;
  const quiverItem = [event.usedItem, event.usedWithItem].find((item) => wornStageOf(item?.getId?.()));
  const other = quiverItem === event.usedItem ? event.usedWithItem : event.usedItem;
  if (!quiverItem || !other || !(other.getId() > 0) || !(other.getAmount() > 0)) return false;
  const { CacheDefinitions, Equipment } = core();
  if (CacheDefinitions.getItem(other.getId())?.wearPos !== Equipment.AMMUNITION_SLOT) return false;
  event.handled = true;
  if (!isArrowOrBolt(other.getId())) {
    player.sendMessage("Dizana's quiver can only hold arrows or bolts.");
    return true;
  }
  if (!meetsQuiverLevel(player, quiverItem)) {
    player.sendMessage("You need 75 Ranged to use Dizana's Quiver.");
    return true;
  }
  if (restrictedAmmo(player, other)) return true;
  const slot = slotOfStack(player, other);
  if (slot >= 0) moveIntoQuiver(player, slot);
  return true;
}

function itemOnItem(event) {
  if (chargeWithSplinters(event) || upgradeWithAva(event) || fillFromInventory(event)) {
    event.handled = true;
  }
}

function checkQuiver({ player, item }) {
  const quiver = item && stageOf(item.getId?.()) ? item : wornQuiverItem(player);
  if (!quiver || stageOf(quiver.getId()) !== "charged") return false;
  const charges = itemCharges(quiver);
  const pct = Math.floor((blessingProgress(quiver) * 100) / BLESSING_COST);
  player.sendMessage(`Dizana's quiver has <col=ff3045>${charges.toLocaleString("en-US")} charges</col> remaining. It has made ${pct}% progress towards being blessed.`);
  return true;
}

// ------------------------------------------------------------------ the slot's options

/** The quiver keeps only an id and an amount, so preset (restricted) ammo would come back plain. */
function restrictedAmmo(player, worn) {
  if (!worn || !(worn.isPresetItem() || worn.isUntradeable() || worn.isUnbankable())) return false;
  player.sendMessage("Preset items cannot be used for this.");
  return true;
}

function wornAmmo(player) {
  const item = player.getEquipment().getItems()[core().Equipment.AMMUNITION_SLOT];
  return item && item.getId() > 0 && item.getAmount() > 0 ? item : null;
}

function setWornAmmo(player, ammo) {
  const { Equipment, Item } = core();
  player.getEquipment().set(Equipment.AMMUNITION_SLOT, ammo ? new Item(ammo.id, ammo.amount) : new Item(-1));
  player.getEquipment().refreshItems();
}

function name(itemId) {
  return core().ItemDefinition.forId(itemId)?.getName?.() ?? "ammunition";
}

function fill(player) {
  const worn = wornAmmo(player);
  if (!worn || (!isArrowOrBolt(worn.getId()) && !isThrownAmmo(worn.getId()))) {
    // rsprox 238/04144.txt:23998, :24037 (and the Wiki): in red. The same with a blessing worn.
    player.sendMessage("<col=ff3045>You have nothing in your worn quiver to fill your Dizana's Quiver with.");
    return;
  }
  if (isThrownAmmo(worn.getId())) {
    player.sendMessage("Dizana's quiver can only hold arrows or bolts.");
    return;
  }
  if (restrictedAmmo(player, worn)) return;
  const ammo = stored(player);
  if (ammo && ammo.id !== worn.getId()) {
    player.sendMessage(`Your quiver already holds ${name(ammo.id)}.`);
    return;
  }
  const total = Math.min(MAX_AMOUNT, (ammo?.amount ?? 0) + worn.getAmount());
  const left = (ammo?.amount ?? 0) + worn.getAmount() - total;
  setWornAmmo(player, left > 0 ? { id: worn.getId(), amount: left } : null);
  store(player, { id: worn.getId(), amount: total });
  ammoSound(player);
}

function swap(player) {
  const ammo = stored(player);
  const worn = wornAmmo(player);
  if (worn && isThrownAmmo(worn.getId())) {
    player.sendMessage("Dizana's quiver can only hold arrows or bolts.");
    return;
  }
  // A blessing can't go into the quiver: it is taken off into the backpack instead.
  const takenOff = worn != null && !isArrowOrBolt(worn.getId());
  if (!takenOff && restrictedAmmo(player, worn)) return;
  if (ammo && !canWear(player, ammo)) return;
  if (takenOff && !core().EquipPacketListener.unequip(player, core().Equipment.AMMUNITION_SLOT)) return;
  setWornAmmo(player, ammo);
  store(player, worn && !takenOff ? { id: worn.getId(), amount: worn.getAmount() } : null);
  ammoSound(player);
}

/**
 * The stored ammo goes into the ammo slot only as wearing it would: its Ranged level (base, as equip checks) and the
 * can-equip rules (a duel's no-ammo rule). Written straight in, dragon arrows went on at any level, in any duel.
 */
function canWear(player, ammo) {
  const item = new (core().Item)(ammo.id, ammo.amount);
  const unmet = EquipmentRequirements.getUnmet(player, item.getDefinition());
  if (unmet != null) {
    player.sendMessage(EquipmentRequirements.refusal(player, item.getDefinition(), unmet));
    return false;
  }
  askingEquipRules = true;
  try {
    return PluginManager.emitCanEquip(player, core().Equipment.AMMUNITION_SLOT, item) !== false;
  } finally {
    askingEquipRules = false;
  }
}

/** Moves the stored ammo to the inventory; true when any moved. */
function remove(player) {
  const ammo = stored(player);
  if (!ammo) return false;
  const inventory = player.getInventory();
  const moved = inventory.getAddableAmount(new (core().Item)(ammo.id, ammo.amount));
  if (moved <= 0) {
    player.sendMessage("You don't have enough inventory space to do that.");
    return false;
  }
  inventory.adds(ammo.id, moved);
  inventory.refreshItems();
  store(player, { id: ammo.id, amount: ammo.amount - moved });
  ammoSound(player);
  return true;
}

/** Quiver-Remove and the item's Empty: rsprox 238/04144.txt:23330, 237/01156.txt:880383, 234/03299.txt:388259. */
function removeWorn(player) {
  if (remove(player)) player.getPacketSender().sendTypedMessage(core().ChatType.SPAM, "You remove the ammo from Dizana's Quiver.");
}

function examine(player) {
  const ammo = stored(player);
  if (ammo) player.sendMessage(core().ItemDefinition.forId(ammo.id)?.getExamine?.() || name(ammo.id));
}

function slotClicked(event) {
  const op = Number(event.opId ?? event.action);
  if (event.groupId === QUIVER_INTERFACE && event.childId === QUIVER_COMPONENT.AMMO_SLOT) {
    event.handled = true;
    if (op === OP.REMOVE) {
      removeWorn(event.player);
      redrawStats(event.player);
    }
    return;
  }
  if (!SLOT_COMPONENTS.some(({ group, child }) => event.groupId === group && event.childId === child)) return;
  event.handled = true;
  if (op === OP.REMOVE) removeWorn(event.player);
  else if (op === OP.FILL_OR_SWAP) (stored(event.player) ? swap : fill)(event.player);
  else if (op === OP.EXAMINE) return examine(event.player);
  redrawStats(event.player);
}

/** The quiver item's "Empty": its ammo to the inventory. */
function emptyQuiver({ player }) {
  if (!stored(player)) {
    player.sendMessage("Dizana's quiver is already empty.");
    return true;
  }
  removeWorn(player);
  redrawStats(player);
  return true;
}

// ------------------------------------------------------------------ Open

function chargesText(stage, charges) {
  if (stage === "blessed") return "";
  if (stage === "charged" && charges > 0) return `Charges: ${charges.toLocaleString("en-US")}`;
  return "Charges: None";
}

function renderOpen(player, clickedItem = null) {
  const quiver = wornQuiverItem(player)
    ?? (clickedItem && wornStageOf(clickedItem.getId?.()) ? clickedItem : null)
    ?? [player.getInventory().getItems?.() ?? [], player.getEquipment().getItems?.() ?? []]
      .flat().find((item) => stageOf(item?.getId?.()));
  // A worn Dizana's max cape is a blessed quiver (wornStageOf), so a carried quiver's Open shows its permanence.
  const stage = quiver ? wornStageOf(quiver.getId()) : "uncharged";
  const charges = quiver ? itemCharges(quiver) : 0;
  sendSlot(player);
  player.getPacketSender().sendString(chargesText(stage, charges), QUIVER_UID(QUIVER_COMPONENT.CHARGES));
}

function openQuiver({ player, item = null }) {
  if (!player || typeof player.getPacketSender !== "function") return false;
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval?.();
  const target = core().CacheDefinitions.getComponentId?.("toplevel_osrs_stretch:sidemodal") ?? SIDE_MODAL_UID;
  const group = core().CacheDefinitions.getInterfaceId?.("dizanas_quiver") ?? QUIVER_INTERFACE;
  player.setInterfaceId?.(group);
  sender.sendSubInterface(target, group, 0);
  renderOpen(player, item);
  return true;
}

// ------------------------------------------------------------------ combat

function resolveAmmo(player) {
  return firedAmmunition(player);
}

function checkAmmo(player, amountRequired, silent) {
  if (!firedAmmunition(player)) return null;
  if (stored(player).amount >= amountRequired) {
    const permission = { player, itemId: stored(player).id, silent, allowed: true };
    pluginApi.emitCustomEvent("ranged:ammo-permission", permission);
    return permission.allowed;
  }
  if (!silent) player.sendMessage("You don't have the required amount of ammunition to fire that.");
  return false;
}

/**
 * Fired quiver ammo breaks, drops where the target stood, or is recovered, as worn ammo does. It is taken when the shot
 * is fired, like worn ammunition (CombatFactory.decrementAmmo); only the floor drop waits for the landing.
 */
function decrementAmmo(player, pos, amount, delayTicks = 0, target) {
  if (!firedAmmunition(player)) return false;
  const { Item, ItemOnGroundManager, Misc, Task, TaskManager } = core();
  const { id: ammoId, amount: held } = stored(player);
  const dropChance = 80 - PluginManager.rangedAmmoRecovery(player);
  // Content may keep some shots out of the roll altogether (a league relic), as the core asks for
  // worn ammunition. `extra`: shots given back on top (Demonic Pacts' Regenerate),
  // added to the same stack. `ownSpending`: this handler claims the shot, so no other is asked for it.
  const saving = { player, target, itemId: ammoId, amount, saved: 0, extra: 0, ownSpending: true };
  pluginApi.emitCustomEvent("ranged:ammo-saving", saving);
  const rolled = amount - Math.min(amount, Math.max(0, saving.saved | 0));
  const extra = Math.max(0, saving.extra | 0);
  let used = 0;
  let dropped = 0;
  for (let shot = 0; shot < rolled; shot++) {
    const roll = Misc.getRandom(99);
    if (roll < BREAK_CHANCE) used++;
    else if (roll < BREAK_CHANCE + dropChance) dropped++;
  }
  const paid = Math.min(used + dropped, held);
  const landed = Math.min(dropped, paid);
  // Emptied without a line, as worn ammo is (rsprox 227/00096:101682); the next attempt says so.
  store(player, { id: ammoId, amount: held - paid + extra });
  if (landed <= 0 || !pos) return true;
  // The arrow belongs to the scene it was fired in, even if its owner leaves before it lands.
  const privateArea = player.getPrivateArea?.();
  const land = () => {
    if (!privateArea?.isDestroyed()) ItemOnGroundManager.registerFiredAmmo(player, new Item(ammoId, landed), pos, privateArea);
  };
  if (delayTicks > 0) {
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(delayTicks);
      }
      execute() {
        this.stop();
        land();
      }
    })());
  } else {
    land();
  }
  return true;
}

function hasSunfire(player) {
  const quiver = wornQuiverItem(player);
  if (!quiver) return false;
  const stage = wornStageOf(quiver.getId());
  return stage === "blessed" || (stage === "charged" && itemCharges(quiver) > 0);
}

/** Quiver ammo counts as worn ammo, and a charged quiver adds Dizana's Sunfire to arrows/bolts. */
function quiverBonuses({ player, bonuses }) {
  if (hasSunfire(player) && activeAmmoId(player) > 0) {
    bonuses[RANGED_ATTACK] += SUNFIRE_ATTACK;
    bonuses[RANGED_STRENGTH] += SUNFIRE_STRENGTH;
  }
  const fired = firedAmmunition(player);
  if (!fired) return;
  const ammoBonuses = core().ItemDefinition.forId(stored(player).id)?.getBonuses?.() ?? [];
  bonuses[RANGED_ATTACK] += Number(ammoBonuses[RANGED_ATTACK] ?? 0);
  bonuses[RANGED_STRENGTH] += Number(ammoBonuses[RANGED_STRENGTH] ?? 0);
}

/**
 * "combat:hit-queued" { player, hit }: 1/3 of shots spend a charge; blessed quivers and self-charged bows (e.g. venator
 * bow) never do (Wiki). Spent when the shot is fired, before its ammunition is taken, so the last arrow counts too.
 */
function spendCharge({ player, hit }) {
  if (!hasSunfire(player)) return;
  const quiver = wornQuiverItem(player);
  if (!quiver || stageOf(quiver.getId()) !== "charged") return;
  if (hit?.getCombatType?.() !== core().CombatType.RANGED) return;
  const weaponId = player.getEquipment().getItems()[core().Equipment.WEAPON_SLOT]?.getId?.() ?? -1;
  const I = itemIdentifiers();
  // The echo venator bow is the same bow (ItemAliases).
  if ([I.VENATOR_BOW, I.VENATOR_BOW_UNCHARGED_].some((id) => core().ItemAliases.same(weaponId, id))) return;
  if (activeAmmoId(player) <= 0) return;
  if (core().Misc.getRandom(2) !== 0) return;
  const left = itemCharges(quiver) - 1;
  if (left > 0) {
    setItemCharges(quiver, left);
    return;
  }
  quiver.setId(idFor("uncharged", isLocked(quiver.getId())));
  setItemCharges(quiver, 0);
  player.getEquipment().refreshItems();
  player.sendMessage("Your Dizana's quiver has run out of charges.");
}

function avaRecovery(player) {
  if (!wornQuiver(player)) return null;
  const tier = savingTier(player);
  return tier > 0 ? tier : null;
}

// ------------------------------------------------------------------ death

function dropCoins(event, amount) {
  if (!event.location || !PlayerDeathTask.allowsLoot(event.player, event.killer, COINS)) return;
  PlayerDeathTask.dropLoot(event, new (core().Item)(COINS, amount));
}

function clearQuiverState(player, item) {
  const stage = stageOf(item.getId());
  if (stage === "charged") item.setId(idFor("uncharged", isLocked(item.getId())));
  setItemCharges(item, 0);
  item.setMetaValue(BLESSING_META, undefined);
  store(player, null);
}

/**
 * Dizana's max cape holds the quiver's ammo while worn, and its Wilderness death keeps the quiver's ammo rule (Wiki,
 * Dizana's quiver: locking applies to "its max cape variant" too): up to level 20, or unlocked above it, the ammo
 * drops where the player died; a locked cape above 20 loses it. The cape itself breaks by broken-items.json, which
 * on a PvP death can change or destroy it before this plugin's death hook sees it, so that death comes through
 * `broken-items:pvp-death`; other Wilderness deaths (to an NPC) through deathItemDrop.
 */
function maxCapeDeathAmmo(event) {
  const { player, item } = event;
  const I = itemIdentifiers();
  if (item?.getId?.() !== I.DIZANAS_MAX_CAPE && item?.getId?.() !== I.DIZANAS_MAX_CAPE_L_) return;
  const locked = item.getId() === I.DIZANAS_MAX_CAPE_L_;
  const level = PlayerDeathTask.deathWildernessLevel(player, killedByPlayer(event));
  const ammo = stored(player);
  if (level <= 0 || !ammo || event.shouldDropItems === false) return;
  if (locked && !killedByPlayer(event)) return; // a death to no player leaves a locked cape as it is
  if (event.location && (level <= 20 || !locked)) {
    PlayerDeathTask.dropLoot(event, new (core().Item)(ammo.id, ammo.amount));
  }
  store(player, null);
}

/** By another player, or a death that costs what one does (PlayerDeathTask.costsAsPvp). */
function killedByPlayer({ player, killer }) {
  return PlayerDeathTask.costsAsPvp(player, killer);
}

/**
 * `broken-items:death-cost` { item, wildernessLevel, cost }: the coins deathItemDrop pays for an unprotected quiver, for
 * the Items Kept on Death screen's guide risk value (Wiki: Items Kept on Death (Interface), Perdu's repair costs).
 */
function answerDeathCost(query) {
  const { item } = query;
  const stage = stageOf(item?.getId?.());
  if (!stage || item.isPresetItem?.() === true || item.isUntradeable?.() === true) return;
  if ((Number(query.wildernessLevel) || 0) > 20) query.cost = isLocked(item.getId()) ? MANGLED_REPAIR_COST : WILDERNESS_RECLAIM;
  else query.cost = stage === "blessed" ? BLESSED_REPAIR_COST : REPAIR_COST;
}

/**
 * A Wilderness death's rules for a quiver it does not protect (Wiki, Dizana's quiver, Blessed Dizana's quiver, (mangled)).
 * Up to level 20 it breaks, and a player killer gets Perdu's repair cost. Above it an unlocked quiver is destroyed, and
 * a locked one is mangled, for 500,000 to the killer. A death to no player does the same to an unlocked quiver, without
 * the coins, and leaves a locked one alone, with its charges and ammo ((l); Death.BrokenItems keeps it). Either way the
 * broken quiver stays with its owner (staysWithOwner; Death.BrokenItems for a player's kill).
 * A blessed quiver has no charges to lose. One of the kept items does not break (Wiki,
 * Spindel/Strategies 15433868: the repair fee is due "if not a protected item in a PVP death"). Ours: it keeps its
 * charges and ammo too, also in a death to no player. The ammo still goes when an unprotected quiver is lost with it.
 * A death that keeps everything (an owner's or a developer's) leaves the quiver and its ammo alone. Only a player's own
 * quiver pays the killer: a preset or meta-untradeable copy pays no coins, as Death.BrokenItems has it for the rest.
 */
function deathItemDrop(event) {
  const { player, item } = event;
  if (event.kept || event.shouldDropItems === false) return;
  const byPlayer = killedByPlayer(event);
  if (!byPlayer && isLocked(item?.getId?.())) return;
  if (!stageOf(item?.getId?.())) {
    maxCapeDeathAmmo(event);
    return;
  }
  const level = PlayerDeathTask.deathWildernessLevel(player, byPlayer);
  if (level <= 0) return;
  const ammo = stored(player);
  const pays = byPlayer && item.isPresetItem?.() !== true && item.isUntradeable?.() !== true;
  const locked = isLocked(item.getId());
  if (level <= 20) {
    const cost = stageOf(item.getId()) === "blessed" ? BLESSED_REPAIR_COST : REPAIR_COST;
    item.setId(brokenIdFor(item.getId()));
    if (pays) dropCoins(event, cost);
  } else if (locked) {
    item.setId(mangledIdFor(item.getId()));
    if (pays) dropCoins(event, MANGLED_REPAIR_COST);
  } else {
    item.setId(-1);
    event.handled = true;
    if (pays) dropCoins(event, WILDERNESS_RECLAIM);
  }
  // Above 20 a locked quiver is kept, but its ammo is lost rather than dropped (Wiki).
  if (ammo && event.location && (level <= 20 || !locked)) {
    PlayerDeathTask.dropLoot(event, new (core().Item)(ammo.id, ammo.amount));
  }
  clearQuiverState(player, item);
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: as deathItemDrop, an unlocked quiver is destroyed above level 20. */
function answerLostToPvpKiller(query) {
  const id = query?.item?.getId?.();
  if (stageOf(id) && !isLocked(id) && Number(query.wildernessLevel) > 20) query.lost = true;
}

/**
 * `items:never-kept-on-death` { item, playerKill, wildernessLevel, neverKept }: as deathItemDrop, a death to no player
 * destroys an unlocked quiver above level 20, so it reaches no grave. A player's kill pays for it (`lost` above).
 */
function answerNeverKept(query) {
  const id = query?.item?.getId?.();
  if (!query.playerKill && stageOf(id) && !isLocked(id) && Number(query.wildernessLevel) > 20) query.neverKept = true;
}

/**
 * `gravestones:pvm-stays` { player, item, wildernessLevel, stays }: up to level 20 Wilderness the quiver a death to no
 * player breaks "will remain in the player's inventory" (Wiki, Dizana's quiver, revision 15376019). Ours: so does one
 * that was broken before, or a second death would send to the grave what the first one left. On the Items Kept on Death
 * screen it is still whole.
 */
function staysWithOwner(query) {
  const I = itemIdentifiers();
  const id = query?.item?.getId?.();
  const level = Number(query.wildernessLevel);
  const broken = [I.DIZANAS_QUIVER_BROKEN_, I.BLESSED_DIZANAS_QUIVER_BROKEN_, I.DIZANAS_QUIVER_L_BROKEN_, I.BLESSED_DIZANAS_QUIVER_L_BROKEN_].includes(id);
  if (level > 0 && level <= 20 && (broken || stageOf(id))) query.stays = true;
}

/**
 * With Ammo-picking behaviour on, ground ammo matching the worn quiver's goes into it. Ours:
 * ammo that matches the worn ammo slot too goes there first (the Ranged combat tutor's pickup).
 */
function pickupIntoQuiver(event) {
  const { player, groundItemId } = event;
  if (player?.getPacketSender?.().getVarbit?.(AMMO_PICKUP_VARBIT) !== 1 || !wornQuiver(player)) return;
  const ammo = stored(player);
  if (!ammo || ammo.id !== groundItemId || wornAmmo(player)?.getId?.() === groundItemId) return;
  takeInto(pluginApi, event, {
    room: () => (wornQuiver(player) && stored(player)?.id === groundItemId ? MAX_AMOUNT - stored(player).amount : 0),
    store: (amount) => {
      store(player, { id: groundItemId, amount: stored(player).amount + amount });
      return amount;
    },
  });
}

/**
 * Wielding arrows or bolts goes into the quiver instead when:
 *  - a quiver is held (worn or carried) and the ammo slot holds something that is neither, a blessing say:
 *    that stays worn (live: rsprox 238/04147.txt:5674, 238/04148.txt:1135 with the quiver only carried);
 *  - the worn quiver already holds that ammo and the ammo slot doesn't: it joins the stack.
 * Below the quiver's Ranged level an occupied slot says so and the wield goes ahead (rsprox 237/01156.txt:20533 tick).
 * The equip's own level checks have already passed; the other can-equip rules (duels, F2P) are asked
 * before the ammo moves.
 */
function wieldIntoQuiver(event) {
  const { player, slot, item } = event;
  if (askingEquipRules || event.unprompted || slot !== core().Equipment.AMMUNITION_SLOT) return;
  const quiverItem = heldQuiverItem(player);
  const id = item?.getId?.() ?? -1;
  const worn = wornAmmo(player);
  if (!quiverItem || worn?.getId() === id || !isArrowOrBolt(id)) return;
  const beside = worn != null && !isArrowOrBolt(worn.getId()) && !isThrownAmmo(worn.getId());
  const joins = wornQuiver(player) && stored(player)?.id === id;
  if (worn && !meetsQuiverLevel(player, quiverItem)) {
    player.sendMessage("You need 75 Ranged to use Dizana's Quiver.");
    return;
  }
  if (!beside && !joins) return;
  const plain = (stack) => Object.keys(stack.getMeta?.() ?? {}).length === 0
    && !stack.isPresetItem?.() && !stack.isUntradeable?.() && !stack.isUnbankable?.();
  if (!plain(item)) return;
  // The equip is of a whole inventory stack; a rule check of some other item (a preset's) is left alone.
  const from = slotOfStack(player, item);
  if (from < 0) return;
  askingEquipRules = true;
  let allowed;
  try {
    allowed = PluginManager.emitCanEquip(player, slot, item) !== false;
  } finally {
    askingEquipRules = false;
  }
  event.allow = false;
  if (allowed) moveIntoQuiver(player, from, { intoSlot: true });
}

function login({ player }) {
  sendSlot(player);
  sendAvaVarbit(player);
}

const BANK_CHARGES = {
  group: 4354, attribute: "bank-charges:dizanas-quiver", max: MAX_CHARGES, materials: [["SUNFIRE_SPLINTERS", 1]],
  read: itemCharges,
  /** Splinters from the bank count towards the blessing as those used on it do. */
  write(item, charges) {
    item.setMetaValue(BLESSING_META, Math.min(BLESSING_COST, blessingProgress(item) + charges - itemCharges(item)));
    setItemCharges(item, charges);
  },
};

module.exports = {
  name: "DizanasQuiver",
  description: "Dizana's quiver: an extra ammunition slot with Fill, charges, Open, Empty and Uncharge, plus its death rules and the Shrine of Ralos blessing.",
  members: true,
  register(api) {
    pluginApi = api;
    api.persistAttribute(ATTRIBUTE);
    api.persistAttribute(AVA_ATTRIBUTE, 0);
    api.onPlayerLogin(login);
    api.onGroundItemPickup(pickupIntoQuiver);
    api.onCanEquip(wieldIntoQuiver);
    api.onInterfaceActionClick(slotClicked);
    api.onItemOnItem(itemOnItem, { noted: false });
    api.onCustomEvent("combat:hit-queued", spendCharge);
    api.onPlayerDeathItemDrop(deathItemDrop);
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
    api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
    api.onCustomEvent("gravestones:pvm-stays", staysWithOwner);
    api.onCustomEvent("broken-items:pvp-death", maxCapeDeathAmmo);
    api.onCustomEvent("broken-items:death-cost", answerDeathCost);
    api.onCustomEvent("item:fill-charges", fillCharges);
    BankCharges.register(api, BANK_CHARGES);
    for (const quiver of QUIVER_NAMES) {
      api.onItemAction(quiver, { Open: openQuiver, Empty: emptyQuiver, Uncharge: uncharge, Check: checkQuiver });
      api.onItemOnObject(quiver, "Shrine of Ralos", blessAtShrine, { noted: false });
    }
    for (const cape of MAX_CAPE_NAMES) {
      api.onItemAction(cape, { Open: openQuiver, Empty: emptyQuiver });
    }
    api.registerRangedAmmoResolver({ resolve: resolveAmmo });
    api.registerRangedAmmoHandler({ checkAmmo, decrementAmmo });
    api.registerRangedAmmoRecovery({ recovery: avaRecovery });
    api.registerBonusProvider({ apply: quiverBonuses });
  },
  ATTRIBUTE,
  CHARGE_META,
  AVA_ATTRIBUTE,
  VARP,
  QUIVER_INTERFACE,
  stored,
  firedAmmunition,
  slotClicked,
  _test: { stageOf, idFor, itemCharges, blessingProgress, chargeWithSplinters, uncharge, blessAtShrine, upgradeWithAva, fillFromInventory, checkQuiver, avaRecovery, hasSunfire, quiverBonuses, spendCharge, deathItemDrop, openQuiver, renderOpen, activeAmmoId, brokenIdFor, pickupIntoQuiver, wieldIntoQuiver, isArrowOrBolt, fillCharges, emptyQuiver },
};
