"use strict";

/**
 * What other plugins (Death's Office) ask of a player's death storage. The emitter reads the
 * answer back from the payload.
 *
 * - `gravestones:makes-grave` { player, playerKill } -> makesGrave: whether this death makes
 *   a grave (handled by Death.Gravestones); default false if the plugin is disabled.
 * - `gravestones:pvm-stays` { player, item, wildernessLevel } -> stays: asked of other plugins, an untradeable that a
 *   death to no player leaves with its owner (Death.Gravestones).
 * - `gravestones:state` { player } -> grave ({ items, fee, officeFee } or null), office
 *   (120 slots of { id, amount, fee } or null), coffer, style, metDeath, inTutorial, ironman.
 * - `world-map:markers` { player } -> grave: the { x, y, z } the world map marks (the grave's own
 *   tile, not the death's), left null without a grave.
 * - `gravestones:expire` { player }: the grave collapses now (Death collecting it early).
 * - `gravestones:move` { player, location } -> moved: the grave now stands on a free tile at or beside `location` (the
 *   Aranei scout's service).
 * - `gravestones:forfeit` { player }: the grave and Death's Office's items are destroyed.
 * - `gravestones:discard` { player, itemIds }: these items in the grave and in Death's Office are gone, as a quest gives
 *   the player another (Shilo Village's finds). A grave left empty goes.
 * - `gravestones:pay-fee` { player, amount, office, check } -> source, message, lines: the death-fee payment. For a retrieval
 *   service, `amount` comes from the first source that covers it ("coffer", "inventory" or "bank", else null), so a
 *   service asks once for each source's part; with `check` that source is only named, and nothing taken. With `office`, Death's Office's fee: every source that pays its part, the
 *   stored coins included ("office", or null when they can't), and `lines` has all the lines.
 * - `gravestones:fee` { player, items } -> fee: what a grave of these { id, amount } would cost.
 * - `gravestones:risk-worth` { itemId } -> worth: what losing one untradeable whole adds to the guide risk value. One that
 *   breaks counts by `broken-items:death-cost` instead, and one that comes apart by its parts.
 * - `gravestones:office-take` { player, slot, count } -> taken: moves up to `count` of an office
 *   stack into the inventory, as far as it fits.
 * - `gravestones:coffer-adjust` { player, amount } -> ok: credits (or with a negative amount,
 *   spends) the Coffer; refused past 2^31-1 or below 0.
 * - `gravestones:set-style` { player, style }: the grave style bought from Death (0 basic,
 *   1 angel); a standing grave changes at once.
 * - `gravestones:met-death` { player }: the player has met Death.
 * - `gravestones:tutorial-end` { player }: the first-death tutorial is over; the timer starts.
 * - `group-ironman:wipe-tradeables` { player, lost(id, amount) }: a leaver who stays a ranked
 *   Group Ironman loses what Death's Office holds that they lose (Wiki, Group Ironman Mode:
 *   "Items in an Item Retrieval Service"). A standing grave is left: it lasts minutes, the leaving
 *   choice comes after a week.
 * Emitted: `gravestones:first-grave` { player, accepted } when a player who hasn't met Death gets
 * a grave; `gravestones:grave-location` { player, location, tile } for an instance to say where
 * its deaths' graves go. A death without a grave (an Ultimate Ironman's, or any with graves off)
 * drops its items on that tile too. `gravestones:survives-wilderness` { player, item, survives } asks whether a
 * supply lost in the Wilderness goes in the grave instead of being deleted (a looting bag's do).
 */
const Common = require("./Common.Gravestones");
const Storage = require("./Storage.Gravestones");
const Fees = require("./Fees.Gravestones");
const Grave = require("./Grave.Gravestones");
const Timer = require("./Timer.Gravestones");

function state(query) {
  const { player } = query;
  const iron = Common.ironmanMode(player) != null;
  const held = Storage.grave(player);
  query.grave = held
    ? {
      location: { x: held.x, y: held.y, z: held.z },
      items: held.items.map((entry) => ({ ...entry })),
      fee: Grave.fee(player, held),
      officeFee: held.items.reduce((sum, { id, amount }) => sum + Fees.officeFee(id, iron) * amount, 0),
    }
    : null;
  query.office = Storage.office(player).map((entry) => (entry ? { ...entry, fee: Fees.officeFee(entry.id, iron) } : null));
  query.coffer = Storage.coffer(player);
  query.style = Storage.style(player);
  query.metDeath = Storage.metDeath(player);
  query.inTutorial = Storage.inTutorial(player);
  query.ironman = Common.ironmanMode(player);
}

/** The Items Kept on Death screen's message while a grave stands (rsprox 2508, 2510). */
const GRAVE_NOTICE = "Some of your items are being held in a gravestone. If you die again before collecting them, in a place where gravestones are used, your items will usually be added to <col=ffffff>the same gravestone</col>, with any overflow <col=ff0000>permanently lost</col>.";

function deathNotice(notice) {
  if (Storage.grave(notice.player)) notice.grave = GRAVE_NOTICE;
}

function worldMapMarkers(markers) {
  const held = Storage.grave(markers.player);
  if (held) markers.grave = { x: held.x, y: held.y, z: held.z };
}

function expire({ player }) {
  Timer.expire(player);
}

function move(request) {
  request.moved = Grave.moveTo(request.player, request.location);
}

/**
 * `gravestones:forfeit` { player }: everything the player's death left behind is destroyed, the
 * standing grave and Death's Office alike (a Hardcore World's death choice: Wiki, "items that would
 * normally go to a gravestone are permanently deleted").
 */
function forfeit({ player }) {
  if (!player) return;
  if (Storage.grave(player)) Grave.remove(player);
  Storage.setOffice(player, []);
}

function discard({ player, itemIds }) {
  const listed = (entry) => entry != null && itemIds.includes(entry.id);
  Grave.discard(player, listed);
  const records = Storage.office(player);
  if (records.some(listed)) Storage.setOffice(player, records.map((entry) => (listed(entry) ? null : entry)));
}

function payFee(request) {
  const { player, amount, office, check } = request;
  Object.assign(request, { source: null, message: null, lines: [] });
  if (amount <= 0) {
    request.source = "free";
  } else if (office) {
    const paid = Fees.pay(player, amount, { stored: Storage.office(player), office });
    if (!paid) return;
    Storage.setOffice(player, paid.stored);
    Object.assign(request, { source: "office", message: paid.lines.at(-1), lines: paid.lines });
  } else {
    const paid = Fees.payFromOne(player, amount, check);
    if (paid) Object.assign(request, paid, { lines: check ? [] : [paid.message] });
  }
}

function officeTake(request) {
  const { player, slot, count } = request;
  const records = Storage.office(player);
  const entry = records[slot];
  request.taken = 0;
  if (!entry || count <= 0) return;
  const inventory = player.getInventory();
  const room = inventory.getAddableAmount(Common.toItem(entry));
  const taken = Math.min(count, entry.amount, room);
  if (taken <= 0) return;
  inventory.add(Common.toItem(entry, taken), true);
  entry.amount -= taken;
  if (entry.amount <= 0) records[slot] = null;
  Storage.setOffice(player, records);
  request.taken = taken;
}

function wipeForGroupIronman({ player, lost }) {
  if (typeof lost !== "function") return;
  const records = Storage.office(player);
  let wiped = false;
  records.forEach((entry, slot) => {
    if (entry && lost(entry.id, entry.amount)) {
      records[slot] = null;
      wiped = true;
    }
  });
  if (wiped) Storage.setOffice(player, records);
}

function cofferAdjust(request) {
  const next = Storage.coffer(request.player) + Math.trunc(request.amount);
  request.ok = next >= 0 && next <= Common.MAX_STACK;
  if (request.ok) Storage.setCoffer(request.player, next);
}

function setStyle({ player, style }) {
  Storage.setStyle(player, style);
  if (Storage.grave(player)) Grave.spawn(player);
}

function metDeath({ player }) {
  Storage.setMetDeath(player);
}

function tutorialEnd({ player }) {
  Timer.startCountdown(player);
}

function feeFor(request) {
  request.fee = Fees.graveFee(request.items ?? [], Common.ironmanMode(request.player) != null);
}

function riskWorth(query) {
  query.worth = Fees.riskWorth(query.itemId);
}

function attach(api) {
  Common.bind(api);
  api.onCustomEvent("gravestones:risk-worth", riskWorth);
  api.onCustomEvent("gravestones:fee", feeFor);
  api.onCustomEvent("gravestones:state", state);
  api.onCustomEvent("world-map:markers", worldMapMarkers);
  api.onCustomEvent("items-kept-on-death:notice", deathNotice);
  api.onCustomEvent("gravestones:expire", expire);
  api.onCustomEvent("gravestones:move", move);
  api.onCustomEvent("gravestones:forfeit", forfeit);
  api.onCustomEvent("gravestones:discard", discard);
  api.onCustomEvent("gravestones:pay-fee", payFee);
  api.onCustomEvent("gravestones:office-take", officeTake);
  api.onCustomEvent("gravestones:coffer-adjust", cofferAdjust);
  api.onCustomEvent("gravestones:set-style", setStyle);
  api.onCustomEvent("gravestones:met-death", metDeath);
  api.onCustomEvent("gravestones:tutorial-end", tutorialEnd);
  api.onCustomEvent("group-ironman:wipe-tradeables", wipeForGroupIronman);
}

module.exports = { attach, wipeForGroupIronman };
