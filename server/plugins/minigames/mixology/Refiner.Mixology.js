"use strict";

/**
 * The refiner beside the bank chest, and the hopper above the mixers.
 *
 * - Refiner (Operate): each herb or unfinished potion becomes paste (data/mastering-mixology.json,
 *   Wiki), with 6 Herblore XP. A click refines one at once and the refiner then works through
 *   the rest every second tick (rsprox captures 4186, 4187: human_alchemy01_mill01_interact01
 *   with -1 herb and +20 Mox paste on each), so clicking every tick doubles the rate (Wiki). Never
 *   two on one tick, however many clicks (4179, ticks 1311-1317; 4187, ticks 58 and 59).
 *   A player who has just walked up waits one tick more (4186, ticks 116-118; 4187, ticks 55-57);
 *   one already standing there does not (4187, ticks 58 and 59).
 *   Using a herb on it is the same click (821, six times; 4179, ticks 4108-4118), only that kind goes in
 *   first and then the rest, slot by slot. Ours: all of that kind before the rest.
 * - Hopper (Deposit, or paste used on it): every paste the player carries goes into the mixer
 *   up to 3,000 of each (varbits 11431-11433): human_alchemy01_hopper01_interact01, then a tick
 *   later the paste, synth 2739 and a message box listing what went in ("You deposit the
 *   following into the mixer:<br>410 Mox paste<br>400 Aga paste"), with varbit busy 1 until the
 *   box closes (4186, ticks 129-132; 4187, ticks 103-105). Both players had walked up to it; that
 *   one already standing there waits that tick too is inferred. Captured refusals: "The mixer can't hold any
 *   more of the paste you're carrying." and "You'll need some Mox, Aga or Lyre paste to
 *   deposit here." (sic).
 */

const Shared = require("./Shared.Mixology");
const ArriveDelay = require("../../objects/ArriveDelay");

const REFINE_XP = 6;
const REFINE_TICKS = 2;
const SOUND_HOPPER = 2739;
const DEPOSIT_TICKS = 1;
const BUSY_VARBIT = 12393;
const MESSAGE = {
  DEPOSITED: "You deposit the following into the mixer:",
  HOPPER_FULL: "The mixer can't hold any more of the paste you're carrying.",
  NO_PASTE: "You'll need some Mox, Aga or Lyre paste to deposit here.",
  /** Not captured. */
  NOTHING_TO_REFINE: "You have nothing that can be refined.",
};

let refinables = null;

/** Item id -> [reagent, paste]. */
function refinable() {
  if (refinables) return refinables;
  const { ItemIdentifiers } = Shared.core();
  refinables = new Map();
  for (const [name, entry] of Object.entries(Shared.DATA.refiner)) {
    const id = ItemIdentifiers[name];
    if (Number.isInteger(id)) refinables.set(id, entry);
  }
  return refinables;
}

/** The refining in progress, so a move or another click ends the old loop. */
const refining = new WeakMap();
/** The tick each player's last herb was refined on. */
const refinedOn = new WeakMap();

function firstRefinable(player) {
  const items = player.getInventory().getItems();
  let first = null;
  for (let slot = 0; slot < items.length; slot++) {
    const id = items[slot]?.getId?.();
    const entry = refinable().get(id);
    if (!entry) continue;
    if (id === usedKind.get(player)) return { slot, entry };
    first ??= { slot, entry };
  }
  return first;
}

function refineOne(player) {
  const found = firstRefinable(player);
  if (!found) return false;
  const [reagent, paste] = found.entry;
  const inventory = player.getInventory();
  inventory.deleteAtSlot(found.slot, 1);
  inventory.adds(Shared.ITEM.PASTE[reagent], paste);
  inventory.refreshItems();
  Shared.animate(player, "human_alchemy01_mill01_interact01");
  Shared.addXp(player, REFINE_XP);
  refinedOn.set(player, Shared.tick());
  return true;
}

/** The herb or potion each player last used on the refiner, which goes in before the others; none after an Operate. */
const usedKind = new WeakMap();

function herbOnRefiner(event) {
  if (refinable().has(event.itemId) && operateRefiner(event)) event.handled = true;
}

function operateRefiner({ player, objectId, itemId }) {
  if (objectId !== Shared.OBJECT.REFINER_ID) return false;
  ArriveDelay.afterArrival(Shared.core(), player, () => {
    usedKind.set(player, itemId);
    refineAll(player);
  });
  return true;
}

/**
 * One herb now, the rest one every second tick until the player moves, dies, leaves or clicks again. A click on
 * the tick the old loop has just refined one takes no second herb: that one counts as the click's.
 */
function refineAll(player) {
  const refinedNow = refinedOn.get(player) === Shared.tick();
  if (refinedNow ? !firstRefinable(player) : !refineOne(player)) {
    player.sendMessage(MESSAGE.NOTHING_TO_REFINE);
    return;
  }
  const { Task, TaskManager } = Shared.core();
  const run = { tile: player.getLocation().clone() };
  refining.set(player, run);
  TaskManager.submit(new (class extends Task {
    constructor() { super(REFINE_TICKS, player, false); }
    execute() {
      const location = player.getLocation();
      const moved = location.getX() !== run.tile.getX() || location.getY() !== run.tile.getY();
      if (!player.isRegistered() || player.isDyingReturn() || refining.get(player) !== run || moved || !refineOne(player)) {
        if (refining.get(player) === run) refining.delete(player);
        this.stop();
      }
    }
  })());
}

/** How much of a carried paste the hopper still takes. */
function depositable(player, reagent) {
  const room = Shared.HOPPER_CAPACITY - Shared.get(player, Shared.VARBIT.AVAILABLE[reagent]);
  return Math.max(0, Math.min(room, player.getInventory().getAmount(Shared.ITEM.PASTE[reagent])));
}

/** Players with the deposit's box up: its close, by any route, clears busy. */
const depositBox = new WeakSet();
/** The tick each player's last paste went in on. */
const pouredOn = new WeakMap();

function deposit(player) {
  const inventory = player.getInventory();
  if (!Shared.REAGENTS.some((reagent) => inventory.getAmount(Shared.ITEM.PASTE[reagent]) > 0)) {
    Shared.statement(player, MESSAGE.NO_PASTE);
    return;
  }
  if (!Shared.REAGENTS.some((reagent) => depositable(player, reagent) > 0)) {
    Shared.statement(player, MESSAGE.HOPPER_FULL);
    return;
  }
  Shared.animate(player, "human_alchemy01_hopper01_interact01");
  const tile = player.getLocation().clone();
  Shared.later(DEPOSIT_TICKS, () => pourIn(player, tile));
}

/** The paste goes in, if the player is still there with it. */
function pourIn(player, tile) {
  if (!player.isRegistered() || player.isDyingReturn() || !player.getLocation().equals(tile)) return;
  const inventory = player.getInventory();
  const lines = [];
  for (const reagent of Shared.REAGENTS) {
    const amount = depositable(player, reagent);
    if (amount <= 0) continue;
    const varbit = Shared.VARBIT.AVAILABLE[reagent];
    inventory.delete(Shared.ITEM.PASTE[reagent], amount);
    Shared.set(player, varbit, Shared.get(player, varbit) + amount);
    lines.push(`${Shared.formatNumber(amount)} ${Shared.REAGENT_NAME[reagent]} paste`);
  }
  if (!lines.length) return;
  inventory.refreshItems();
  Shared.sound(player, SOUND_HOPPER);
  Shared.statement(player, [MESSAGE.DEPOSITED, ...lines].join("<br>"));
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  depositBox.add(player);
  pouredOn.set(player, Shared.tick());
}

/**
 * A walk, or a click in the world or the inventory (so a teleport tablet too), on the tick the paste goes in came
 * while the player waited for it: ignored, as ArriveDelay.js does for its delay, or it would close the box before it is
 * seen. Inferred: no public recording has such a click. A spellbook teleport and a logout are not world input: they go
 * through, and the teleport closes the box on that tick.
 */
function ignoreInputWhenPoured(input) {
  if (pouredOn.get(input.player) === Shared.tick()) input.handled = true;
}

function boxClosed({ player }) {
  if (!player || !depositBox.delete(player)) return;
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

function depositAll({ player, objectId }) {
  if (objectId !== Shared.OBJECT.HOPPER_ID) return false;
  deposit(player);
  return true;
}

function pasteOnHopper({ player, objectId }) {
  if (objectId !== Shared.OBJECT.HOPPER_ID) return false;
  deposit(player);
  return true;
}

module.exports = function attachRefiner(api) {
  ArriveDelay.ignoreInputWhenDue(api);
  api.onObjectInteraction(Shared.OBJECT.REFINER, { Operate: operateRefiner });
  api.onObjectInteraction(Shared.OBJECT.HOPPER, { Deposit: depositAll });
  api.onItemOnObject(herbOnRefiner);
  api.onItemOnObject("Mox paste", Shared.OBJECT.HOPPER, pasteOnHopper);
  api.onItemOnObject("Aga paste", Shared.OBJECT.HOPPER, pasteOnHopper);
  api.onItemOnObject("Lye paste", Shared.OBJECT.HOPPER, pasteOnHopper);
  api.onCustomEvent("interface:closed", boxClosed);
  api.onCustomEvent("player:world-input", ignoreInputWhenPoured);
};
