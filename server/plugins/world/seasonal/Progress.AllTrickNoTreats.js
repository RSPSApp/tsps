"use strict";

// 2026 Halloween event (All Trick, No Treats) progression. Nothing in the cache reads hw26_main, so its values are this
// server's own steps; the counts and the bit for each lantern and trick-or-treater are the cache's.
// See server/docs/halloween-2026-source.md.
const BUNDLE = "halloween-2026";
const PROGRESS_ATTRIBUTE = "halloween-2026:progress";
const CHANGED = "halloween-2026:changed";
const STAGE = Object.freeze({
  NEW: 0, SMASHING: 5, SMASHED: 10, SPOOKING: 15, SPOOKED: 20, ONIONS: 25, SICKENED: 30, SAVED: 35, COMPLETE: 40,
});
const STAGES = new Set(Object.values(STAGE));
const LANTERNS = 8, TREATERS = 5;
const SUGAR = "hw26_sugar", MOLTEN_SUGAR = "hw26_molten_sugar", OLD_ONION = "hw26_onion", CANDY_ONION = "hw26_candy_onion";

const all = count => (1 << count) - 1;
const has = (value, index) => (value & (1 << index)) !== 0;
const count = value => value.toString(2).replaceAll("0", "").length;

function initial() {
  return { version: 1, revision: 0, stage: STAGE.NEW, smashed: 0, spooked: 0, sickened: 0, sugared: false, tradeableClaimed: false };
}
function mask(value, size) { return Number.isInteger(value) && value >= 0 && value <= all(size); }
function read(player) {
  const raw = player.getAttribute(PROGRESS_ATTRIBUTE);
  if (raw === undefined || raw === null) return initial();
  if (raw.version !== 1 || !Number.isSafeInteger(raw.revision) || raw.revision < 0 || !STAGES.has(raw.stage) ||
    !mask(raw.smashed, LANTERNS) || !mask(raw.spooked, TREATERS) || !mask(raw.sickened, TREATERS)) {
    throw new Error("Invalid Halloween 2026 progress");
  }
  return { ...initial(), ...raw, sugared: raw.sugared === true, tradeableClaimed: raw.tradeableClaimed === true };
}
/** Applies one named transition when its precondition still holds; false otherwise. */
function update(api, player, change) {
  const state = read(player);
  if (change(state) !== true) return false;
  state.revision++;
  player.setAttribute(PROGRESS_ATTRIBUTE, state);
  api.emitCustomEvent(CHANGED, { player });
  return true;
}
function advance(api, player, from, to) {
  return update(api, player, state => state.stage === from && (state.stage = to, true));
}
/** Sets one bit of a mask at `stage`; the last bit moves on to `next`. */
function mark(api, player, { stage, next, field, index, size }) {
  return update(api, player, state => {
    if (state.stage !== stage || has(state[field], index)) return false;
    state[field] |= 1 << index;
    if (state[field] === all(size)) state.stage = next;
    return true;
  });
}
function smash(api, player, index) {
  return mark(api, player, { stage: STAGE.SMASHING, next: STAGE.SMASHED, field: "smashed", index, size: LANTERNS });
}
function spook(api, player, index) {
  return mark(api, player, { stage: STAGE.SPOOKING, next: STAGE.SPOOKED, field: "spooked", index, size: TREATERS });
}
function sicken(api, player, index) {
  return mark(api, player, { stage: STAGE.ONIONS, next: STAGE.SICKENED, field: "sickened", index, size: TREATERS });
}

function itemId(api, symbol) {
  const id = api.core.CacheDefinitions.getObjId(symbol);
  if (id === null || id === undefined) throw new Error("Missing Halloween 2026 item " + symbol);
  return id;
}
function holds(api, player, symbol) { return player.getInventory().getAmount(itemId(api, symbol)) > 0; }
/** Carried or banked. */
function owns(api, player, symbol) {
  const id = itemId(api, symbol), banks = player.getBanks().slice(0, api.core.Bank.BANK_SEARCH_TAB_INDEX);
  return [player.getInventory(), ...banks].some(container => container && container.getAmount(id) > 0);
}
function fits(api, player, symbol) { return player.getInventory().getAddableAmount(new api.core.Item(itemId(api, symbol), 1)) === 1; }
/** Gives one of an event item; false when it does not fit. */
function give(api, player, symbol) {
  if (!fits(api, player, symbol)) return false;
  player.getInventory().addItem(new api.core.Item(itemId(api, symbol), 1));
  return true;
}
function take(api, player, symbol) {
  const inventory = player.getInventory(), slot = inventory.getSlotForItemId(itemId(api, symbol));
  if (slot < 0) return false;
  inventory.deleteAtSlot(slot, 1);
  return true;
}
/** Turns the item in `slot` into another in the same slot; false when it is no longer there. */
function turn(api, player, slot, from, to) {
  const inventory = player.getInventory(), held = inventory.getItems()[slot];
  if (held?.getId() !== itemId(api, from) || held.getAmount() !== 1) return false;
  inventory.setItem(slot, new api.core.Item(itemId(api, to), 1)).refreshItems();
  return true;
}

/** Native varbit values for this player's progress. */
function varbits(state) {
  const values = {
    hw26_main: state.stage, hw26_pumpkins_smashed: count(state.smashed),
    hw26_kids_tricked: count(state.spooked), hw26_adults_tricked: count(state.sickened),
  };
  for (let index = 0; index < LANTERNS; index++) values["hw26_jackolantern_smashed_" + (index + 1)] = has(state.smashed, index) ? 1 : 0;
  for (let index = 0; index < TREATERS; index++) {
    values["hw26_child_tricked_" + (index + 1)] = has(state.spooked, index) ? 1 : 0;
    values["hw26_adult_tricked_" + (index + 1)] = has(state.sickened, index) ? 1 : 0;
  }
  return values;
}

module.exports = {
  BUNDLE, PROGRESS_ATTRIBUTE, CHANGED, STAGE, LANTERNS, TREATERS, SUGAR, MOLTEN_SUGAR, OLD_ONION, CANDY_ONION,
  all, has, initial, read, update, advance, smash, spook, sicken, itemId, holds, owns, fits, give, take, turn, varbits,
};
