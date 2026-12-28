"use strict";

// 2026 Christmas event (A Change of Claus) progression. The stages are values of the cache's xmas26_main varbit:
// its multilocs and multinpcs change at 15 (the sealed present box), 20 (the open one), 25 (Angela's toy cat) and
// 30 (the last value the present box shows at). 5, 10, 35 and 40 are this server's own steps between those.
// See server/docs/christmas-2026-source.md.
const BUNDLE = "christmas-2026";
const PROGRESS_ATTRIBUTE = "christmas-2026:progress";
const CHANGED = "christmas-2026:changed";
const STAGE = Object.freeze({
  NEW: 0, DECORATING: 5, DECORATED: 10, LETTER: 15, PRESENTS: 20, DELIVERED: 25, INVASION: 30, RETREAT: 35, COMPLETE: 40,
});
const STAGES = new Set(Object.values(STAGE));
const DECORATIONS = 4, PRESENTS = 3, MINIONS = 3;
/** The children in the order of the presents xmas26_present_1..3: red, yellow and blue. */
const CHILDREN = Object.freeze(["felix", "madeline", "roland"]);
/** The minions in the order of the varbits xmas26_minion_1..3. */
const MINION_ROLES = Object.freeze(["icefiend", "spider", "crab"]);
const LETTER = "xmas26_santas_letter", DUST = "xmas26_magic_dust";

const all = count => (1 << count) - 1;
const present = index => "xmas26_present_" + (index + 1);

function initial() {
  return { version: 1, revision: 0, stage: STAGE.NEW, decorations: 0, delivered: 0, dusted: 0, briefed: false, tradeableClaimed: false };
}
function mask(value, count) { return Number.isInteger(value) && value >= 0 && value <= all(count); }
function read(player) {
  const raw = player.getAttribute(PROGRESS_ATTRIBUTE);
  if (raw === undefined || raw === null) return initial();
  if (raw.version !== 1 || !Number.isSafeInteger(raw.revision) || raw.revision < 0 || !STAGES.has(raw.stage) ||
    !mask(raw.decorations, DECORATIONS) || !mask(raw.delivered, PRESENTS) || !mask(raw.dusted, MINIONS)) {
    throw new Error("Invalid Christmas 2026 progress");
  }
  return { ...initial(), ...raw, briefed: raw.briefed === true, tradeableClaimed: raw.tradeableClaimed === true };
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
function mark(api, player, { stage, next, field, index, count }) {
  return update(api, player, state => {
    if (state.stage !== stage || state[field] & (1 << index)) return false;
    state[field] |= 1 << index;
    if (state[field] === all(count)) state.stage = next;
    return true;
  });
}
function decorate(api, player, index) {
  return mark(api, player, { stage: STAGE.DECORATING, next: STAGE.DECORATED, field: "decorations", index, count: DECORATIONS });
}
function deliver(api, player, index) {
  return mark(api, player, { stage: STAGE.PRESENTS, next: STAGE.DELIVERED, field: "delivered", index, count: PRESENTS });
}
function dust(api, player, index) {
  return mark(api, player, { stage: STAGE.INVASION, next: STAGE.RETREAT, field: "dusted", index, count: MINIONS });
}
function has(value, index) { return (value & (1 << index)) !== 0; }

function itemId(api, symbol) {
  const id = api.core.CacheDefinitions.getObjId(symbol);
  if (id === null || id === undefined) throw new Error("Missing Christmas 2026 item " + symbol);
  return id;
}
function holds(api, player, symbol) { return player.getInventory().getAmount(itemId(api, symbol)) > 0; }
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

/** Every one of an event item the player carries. */
function takeAll(api, player, symbol) { while (take(api, player, symbol)); }

/** Where Anti-Santa stands: 0 by the palace gate, at both ends of the event, 1 decorating once the first box is up, 2 gone from both. */
function squareSpot(state) {
  if (state.stage >= STAGE.RETREAT) return 0;
  if (state.stage >= STAGE.PRESENTS) return 2;
  return state.decorations > 0 ? 1 : 0;
}
/** Native varbit values for this player's progress. */
function varbits(state) {
  const { stage } = state, values = {
    xmas26_main: stage,
    xmas26_anti_santa_varrock_square: squareSpot(state),
    xmas26_anti_santa_presents: stage === STAGE.PRESENTS ? 1 : 0,
    xmas26_anti_santa_house: stage === STAGE.DELIVERED ? 1 : 0,
    xmas26_anti_santa_stopping_minions: stage === STAGE.INVASION ? 1 : 0,
  };
  for (let index = 0; index < PRESENTS; index++) values["xmas26_present_" + (index + 1)] = has(state.delivered, index) ? 1 : 0;
  for (let index = 0; index < DECORATIONS; index++) values["xmas26_decoration_" + (index + 1)] = has(state.decorations, index) ? 1 : 0;
  for (let index = 0; index < MINIONS; index++) {
    values["xmas26_minion_" + (index + 1)] = stage === STAGE.INVASION && !has(state.dusted, index) ? 1 : 0;
  }
  return values;
}

module.exports = {
  BUNDLE, PROGRESS_ATTRIBUTE, CHANGED, STAGE, CHILDREN, MINION_ROLES, LETTER, DUST, DECORATIONS, PRESENTS, MINIONS,
  all, present, initial, read, update, advance, decorate, deliver, dust, has, itemId, holds, fits, give, take, takeAll, varbits,
};
