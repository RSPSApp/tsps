"use strict";

/**
 * Moon equipment's degradation (Wiki: Moon equipment, revision 15363383): the Blood, Blue and Eclipse Moon helm,
 * chestplate and tassets. Each piece has 3,000 points, kept on the piece (item meta, as Barrows'). The new piece
 * becomes its used form on its first point and its broken form at 0, which stays worn with no stats ("will lose all
 * stat bonuses when it becomes fully degraded") but cannot be put on again until repaired. The Last Man Standing
 * copies have no used form and never wear.
 *
 * Sourced:
 * - The combat wear clock is Barrows' (CombatWear.js): rsprox 2600 (revision 229) swings on tick 2671 and on 2672 the
 *   new pieces become used, after the Barrows line, one line each in the order chestplate, tassets, helm; rsprox 3926
 *   (revision 236) tick 624 wears them on an incoming hit alone, on the tick it lands; rsprox 4057 (revision 237)
 *   wears a single piece.
 * - "<col=ff3045>Your Blood Moon helm has degraded slightly.</col>", singular "has": colour ff3045 in 3926 and 4057,
 *   e00a19 in 2600 (revision 229); the newest is used. The pieces were renamed "Blood moon helm" to "Blood Moon helm"
 *   on 16 September 2026 (Wiki), so the line names them as the cache does.
 * - Check, carried and worn (2600 ticks 197-202, 1660): "Your Blood Moon helm has 2,996 charges remaining.", recorded
 *   as "Blood moon helm" before the rename.
 * - Repair (EquipmentRepair): 500 coins per point lost (Wiki; Module:Moons item repair calculator 15110655), to the
 *   new piece (2600 ticks 3564-3568).
 * - Death (Wiki: Items Kept on Death 15433911, degradeable items): an unkept new or used piece goes to a player
 *   killer in the Wilderness as its broken form; after a PvM death nothing breaks and an unkept used piece goes to
 *   the grave; the Items Kept on Death preview follows this, showing a used piece lost in the Wilderness.
 *
 * Ours, each because no recording or Wiki text covers it:
 * - The break line "<col=ff3045>Your Blood Moon helm has fully degraded.</col>": the recorded colour and the Barrows
 *   break line, without "and can no longer be used" since the broken piece stays worn.
 * - No line for the points in between, as Barrows has none between its stages.
 * - A used piece with no saved count has 2,999: the used form only exists once a point is spent.
 * - Dropping a used piece breaks it, after Barrows' warning: the update of 8 January 2025 (Wiki: Update:Run Energy
 *   Changes 14833541) fixed Moon pieces that broke too early on drop, so they break; which forms break is not said,
 *   and a new piece is a tradeable item, so it drops whole.
 * - Equipping a broken piece another way than its options is refused with a short line, as Barrows does.
 * - Wear order across mixed sets is by slot (chestplate, tassets, helm), the recorded order within one set.
 * - Check at 1 says "1 charge", singular, as the Slayer's staff (e)'s Check does; no recording reaches 1.
 */
const ValueWarning = require("../interface/ValueWarning");
const { attachCombatWear } = require("./CombatWear");

const META_KEY = "moon-equipment";
const MAX_CHARGES = 3000;
/** Ours: a used piece without a saved count has spent its first point. */
const UNSAVED_USED_CHARGES = MAX_CHARGES - 1;
const REPAIR_COST_PER_POINT = 500;
const COLOUR = "ff3045";
const SETS = ["BLOOD", "BLUE", "ECLIPSE"];
/** The worn order of the degrade lines: chestplate, tassets, helm. */
const PARTS = [["CHESTPLATE", "BODY_SLOT"], ["TASSETS", "LEG_SLOT"], ["HELM", "HEAD_SLOT"]];
/** This warning's name in "item:drop-warning"'s `answered`. */
const DROP_WARNING = "moon-break";
/** Barrows' drop warning (Wiki: Dharok's helm). */
const DROP_WARNING_TEXT = "If you drop this item it will break. Are you sure you want to drop it?";

let pluginApi;
let core;
/** The worn slots in degrade order. */
let wearSlots = [];
/** Every piece's forms by any of its ids: { new, used, broken }. */
let pieces = new Map();
let names = [];

function pieceOf(id) {
  return pieces.get(id) ?? null;
}

function isNew(id) {
  return pieceOf(id)?.new === id;
}

function isUsed(id) {
  return pieceOf(id)?.used === id;
}

function isBroken(id) {
  return pieceOf(id)?.broken === id;
}

function charges(item) {
  const id = item?.getId?.();
  if (isNew(id)) return MAX_CHARGES;
  if (!isUsed(id)) return 0;
  const saved = Number(item.getMetaValue?.(META_KEY)?.charges);
  return Number.isInteger(saved) ? Math.max(0, Math.min(MAX_CHARGES, saved)) : UNSAVED_USED_CHARGES;
}

/** Sets the piece's charges and the form that goes with them. */
function setCharges(item, value) {
  const piece = pieceOf(item.getId());
  const left = Math.max(0, Math.min(MAX_CHARGES, Math.floor(value)));
  if (left === MAX_CHARGES) item.setId(piece.new).setMetaValue(META_KEY, undefined);
  else if (left === 0) item.setId(piece.broken).setMetaValue(META_KEY, undefined);
  else item.setId(piece.used).setMetaValue(META_KEY, { charges: left });
}

function name(item) {
  return item.getDefinition().getName();
}

/** One point off every worn new or used piece; a line when one turns used or broken. */
function wear(player) {
  const equipment = player.getEquipment();
  let changed = false;
  for (const slot of wearSlots) {
    const item = equipment.get(slot);
    const id = item?.getId?.();
    if (!isNew(id) && !isUsed(id)) continue;
    const pieceName = name(item);
    setCharges(item, charges(item) - 1);
    changed = true;
    if (isNew(id)) player.sendMessage(`<col=${COLOUR}>Your ${pieceName} has degraded slightly.</col>`);
    else if (isBroken(item.getId())) player.sendMessage(`<col=${COLOUR}>Your ${pieceName} has fully degraded.</col>`);
  }
  if (!changed) return;
  // Sending the worn container also flags the appearance (PacketSender.sendItemContainer).
  equipment.refreshItems();
  pluginApi.getBonusManager().update(player);
}

function check({ player, item }) {
  if (!isUsed(item?.getId?.())) return false;
  const left = charges(item);
  player.sendMessage(`Your ${name(item)} has ${left.toLocaleString("en-US")} ${left === 1 ? "charge" : "charges"} remaining.`);
  return true;
}

function refuseBroken(event) {
  if (!isBroken(event.item?.getId?.())) return;
  event.allow = false;
  event.player.sendMessage("This Moon equipment is broken and must be repaired before you can wear it.");
}

/** "item:drop-warning": a used piece asks first, with Barrows' warning. */
function dropWarning(request) {
  const { player, item } = request ?? {};
  const id = item?.getId?.();
  if (!player || request.warned || request.answered?.includes(DROP_WARNING) || !isUsed(id)) return;
  request.warned = true;
  ValueWarning.confirm(core, player, {
    itemId: id,
    text: DROP_WARNING_TEXT,
    title: `${name(item)}: Really drop it?`,
    yes: "Drop it.",
    no: "No, keep it.",
    proceed: () => request.proceed(DROP_WARNING),
  });
}

/** "item:dropping": the used piece breaks as it leaves the inventory, once every warning is answered. */
function breakOnDrop({ item }) {
  if (isUsed(item?.getId?.())) setCharges(item, 0);
}

/**
 * A player kill in the Wilderness or on PvP-world ground (as Barrows', Wilderness.isIn) gives the killer an unkept
 * new or used piece broken; after any other death it is lost as it is. A death that keeps everything (an owner's or a
 * developer's) breaks nothing. The broken piece is tradeable, so a loot key takes it: the used piece's drop was judged
 * before this hook, as untradeable.
 */
function breakOnDeath(event) {
  const pvp = event.killer?.isPlayer?.() === true && event.killer !== event.player && core.Wilderness.isIn(event.player);
  const id = event.item?.getId?.();
  if (!pvp || event.kept || event.shouldDropItems === false || (!isNew(id) && !isUsed(id))) return;
  setCharges(event.item, 0);
  event.dropEligible = event.item.isPlayerTradeable();
}

/** "items:lost-to-pvp-killer": the Wilderness preview shows a used piece lost, as a player kill there breaks it. */
function lostToPvpKiller(query) {
  if (Number(query?.wildernessLevel) > 0 && isUsed(query.item?.getId?.())) query.lost = true;
}

/** "equipment-repair:pieces": every used or broken piece in the inventory, at 500 coins per point lost. */
function repairPieces(request) {
  for (const item of request.player.getInventory().getItems()) {
    const id = item?.getId?.();
    if (!isUsed(id) && !isBroken(id)) continue;
    request.pieces.push({
      item,
      cost: (MAX_CHARGES - charges(item)) * REPAIR_COST_PER_POINT,
      repair: () => setCharges(item, MAX_CHARGES),
    });
  }
}

function attach(api) {
  pluginApi = api;
  core = api.core;
  const { Equipment, ItemIdentifiers: I } = core;
  wearSlots = PARTS.map(([, slot]) => Equipment[slot]);
  pieces = new Map();
  names = [];
  for (const set of SETS) {
    for (const [part] of PARTS) {
      const key = `${set}_MOON_${part}`;
      const piece = { new: I[key], used: I[`${key}_4`], broken: I[`${key}_BROKEN_`] };
      for (const id of Object.values(piece)) pieces.set(id, piece);
      names.push(core.ItemDefinition.forId(piece.used).getName());
    }
  }
}

module.exports = {
  name: "MoonEquipment",
  description: "Moon armour from the Perilous Moons wears out in combat as Barrows equipment does (3,000 points): Check, the broken form at 0 and breaking when dropped or lost to a player killer. EquipmentRepair repairs it.",
  members: true,
  _test: { charges, setCharges, wear, pieceOf, isNew, isUsed, isBroken, DROP_WARNING_TEXT, META_KEY },
  register(api) {
    attach(api);
    attachCombatWear(api, wear);
    for (const itemName of names) api.onItemAction(itemName, { Check: check });
    api.onCanEquip(refuseBroken);
    api.onCustomEvent("item:drop-warning", dropWarning);
    api.onCustomEvent("item:dropping", breakOnDrop);
    api.onPlayerDeathItemDrop(breakOnDeath);
    api.onCustomEvent("items:lost-to-pvp-killer", lostToPvpKiller);
    api.onCustomEvent("equipment-repair:pieces", repairPieces);
  },
};
