"use strict";

// 2024 Halloween event (Pumpkin by numbers) progression. hw24_main's values and the varbits' are live's, read off the
// recording the source document names. See server/docs/halloween-2024-source.md.
const { colours: COLOURS, headFaces: HEAD_FACES, pixels: PIXELS } = require("./data/halloween-2024-scene.json");
const BUNDLE = "halloween-2024";
const PROGRESS_ATTRIBUTE = "halloween-2024:progress";
const CHANGED = "halloween-2024:changed";
const STAGE = Object.freeze({
  NEW: 0, MET: 5, DECLINED: 7, STARTED: 10, HARVESTING: 15, HARVESTED: 20, CARVING: 25, CARVED: 27, HEAD: 30, CROWS: 32,
  SEEDLESS: 35, PETE: 37, SEEDS: 40, PLANTING: 45, PLANTED: 50, GROWN: 52, REWARDS: 55, REUNITED: 57, READY: 60, COMPLETE: 63,
});
/** hw24_main once half the pumpkins lie in the bin, which then shows half full. */
const HALF_HARVESTED = 17, HALF = PIXELS.length / 2;
const STAGES = new Set(Object.values(STAGE));
const MAP = "hw24_map", SEEDS = "hw24_seed_packet", PUMPKIN = "hw24_pumpkin_";
const ALL = (1 << PIXELS.length) - 1;
/** What a pixel's varbit adds to the colour (1 to 7): a seedling is the number itself, a grown plant 7 more. */
const GROWN = COLOURS.length, HEADS = COLOURS.length * HEAD_FACES.length;

const has = (mask, index) => (mask & (1 << index)) !== 0;
const count = mask => mask.toString(2).replaceAll("0", "").length;
/** The number a colour has on the map and the seed packets. */
const number = colour => COLOURS.findIndex(row => row.key === colour) + 1;

function initial() { return { version: 1, revision: 0, stage: STAGE.NEW, harvested: 0, planted: 0, head: 0, tradeableClaimed: false }; }
function within(value, most) { return Number.isInteger(value) && value >= 0 && value <= most; }
function read(player) {
  const raw = player.getAttribute(PROGRESS_ATTRIBUTE);
  if (raw === undefined || raw === null) return initial();
  if (raw.version !== 1 || !Number.isSafeInteger(raw.revision) || raw.revision < 0 || !STAGES.has(raw.stage) ||
    !within(raw.harvested, ALL) || !within(raw.planted, ALL) || !within(raw.head, HEADS)) {
    throw new Error("Invalid Halloween 2024 progress");
  }
  return { ...initial(), ...raw, tradeableClaimed: raw.tradeableClaimed === true };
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
/** Moves on to `to` from any stage since `from`; never back. */
function advance(api, player, from, to) {
  return update(api, player, state => state.stage >= from && state.stage < to && (state.stage = to, true));
}
/** Sets one patch's bit at `stage`; the last one moves on to `next`. */
function mark(api, player, { stage, next, field, index }) {
  return update(api, player, state => {
    if (state.stage !== stage || has(state[field], index)) return false;
    state[field] |= 1 << index;
    if (state[field] === ALL) state.stage = next;
    return true;
  });
}
function harvest(api, player, index) {
  return mark(api, player, { stage: STAGE.HARVESTING, next: STAGE.HARVESTED, field: "harvested", index });
}
function plant(api, player, index) {
  return mark(api, player, { stage: STAGE.PLANTING, next: STAGE.PLANTED, field: "planted", index });
}
/** Puts a carved pumpkin on the scarecrow; the first one finishes the carving. */
function affix(api, player, head) {
  return update(api, player, state => {
    if (state.stage < STAGE.CARVING) return false;
    if (state.stage < STAGE.HEAD) state.stage = STAGE.HEAD;
    state.head = head;
    return true;
  });
}

function itemId(api, symbol) {
  const id = api.core.CacheDefinitions.getObjId(symbol);
  if (id === null || id === undefined) throw new Error("Missing Halloween 2024 item " + symbol);
  return id;
}
/** The pumpkins by item id: { colour, face }, `face` null for an uncarved one. Built once; the ids are the event's own. */
let pumpkinsById = null;
function pumpkins(api) {
  return pumpkinsById ??= new Map(COLOURS.flatMap(({ key: colour }) => [null, ...HEAD_FACES].map(face =>
    [itemId(api, PUMPKIN + colour + (face ? "_" + face : "")), { colour, face }])));
}
/** Every item that goes with the event: the map, the seeds and the pumpkins. */
function items(api) { return new Set([itemId(api, MAP), itemId(api, SEEDS), ...pumpkins(api).keys()]); }
function pumpkin(api, id) { return pumpkins(api).get(id) ?? null; }
/** hw24_scarecrow_head for a carved pumpkin. */
function headValue({ colour, face }) { return (number(colour) - 1) * HEAD_FACES.length + HEAD_FACES.indexOf(face) + 1; }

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
/** Takes every one of an event item the player carries. */
function take(api, player, symbol) {
  const id = itemId(api, symbol), inventory = player.getInventory();
  for (let slot = inventory.getSlotForItemId(id); slot >= 0; slot = inventory.getSlotForItemId(id)) inventory.deleteAtSlot(slot, inventory.get(slot).getAmount());
}

/** hw24_main's value: the stage, or 17 with half the harvest in the bin. */
function main(state) { return state.stage === STAGE.HARVESTING && count(state.harvested) >= HALF ? HALF_HARVESTED : state.stage; }
/** A patch shows the wrong pumpkin until it is harvested, then nothing until it is planted with the right one. */
function pixel(state, index) {
  const { wrong, right } = PIXELS[index];
  if (state.stage <= STAGE.HARVESTING) return has(state.harvested, index) ? 0 : GROWN + number(wrong);
  if (!has(state.planted, index)) return 0;
  return number(right) + (state.stage >= STAGE.GROWN ? GROWN : 0);
}
/** Native varbit values for this player's progress. */
function varbits(state) {
  const crows = state.stage >= STAGE.CROWS ? 1 : 0;
  const values = { hw24_main: main(state), hw24_scarecrow_head: state.head, hw24_crows: crows };
  for (let index = 0; index < PIXELS.length; index++) values["hw24_pixel_" + String(index).padStart(2, "0")] = pixel(state, index);
  return values;
}

module.exports = {
  BUNDLE, PROGRESS_ATTRIBUTE, CHANGED, STAGE, COLOURS, HEAD_FACES, PIXELS, ALL, MAP, SEEDS, PUMPKIN,
  has, count, number, initial, read, update, advance, harvest, plant, affix, itemId, items, pumpkin, headValue,
  holds, owns, fits, give, take, main, pixel, varbits,
};
