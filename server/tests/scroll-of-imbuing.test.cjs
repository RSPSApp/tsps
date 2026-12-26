// Run after `yarn build`: node --test tests/scroll-of-imbuing.test.cjs
// #8171: the Scroll of Imbuing on the Nightmare Zone's rings makes their Emir's Arena (pvpa_) forms, and
// Uncharge gives the scroll back; masks, helmets and salve amulets stay with their own plugins.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Scroll = require("../plugins/items/ScrollOfImbuing.plugin");

let core;
let onItemOnItem;
const uncharges = new Map();
let prompt;

before(async () => {
  await CachePipeline.initialize();
  core = PluginManager.getCoreApi();
  Scroll.register({
    core,
    onServerStartup: (start) => start(),
    onItemOnItem: (fn) => { onItemOnItem = fn; },
    onCustomEvent() {},
    onPlayerDeathItemDrop() {},
    onItemAction: (name, actions) => uncharges.set(name, actions.Uncharge),
    sendMultiChatboxPrompt: (player, title, yes, onYes) => { prompt = { title, yes, onYes }; },
  });
});

function item(id, amount = 1, preset = false) {
  let current = id;
  return { isPresetItem: () => preset, getId: () => current, setId: (next) => { current = next; }, getAmount: () => amount };
}

function player(...items) {
  const slots = [...items, ...new Array(28 - items.length).fill(null)];
  const messages = [];
  const inventory = {
    getItems: () => slots,
    deleteAtSlot(slot) { slots[slot] = null; },
    getAddableAmount: () => (slots.includes(null) ? 1 : 0),
    add(added) { slots[slots.indexOf(null)] = item(added.getId()); },
    full() { messages.push("full"); },
    refreshItems() {},
  };
  return { slots, messages, getInventory: () => inventory, sendMessage: (m) => messages.push(m) };
}

function use(p, used, usedWith) {
  const event = { player: p, usedItem: used, usedWithItem: usedWith, usedItemId: used.getId(), usedWithItemId: usedWith.getId(), handled: false };
  onItemOnItem(event);
  return event;
}

test("the scroll imbues every Nightmare Zone ring into its pvpa form, and only those", () => {
  const I = core.ItemIdentifiers;
  const map = Scroll._test.imbued();
  assert.equal(map.get(I.RING_OF_THE_GODS), 26764, "pvpa_rotg");
  assert.equal(map.get(I.BERSERKER_RING), 26770, "pvpa_berzerker_ring");
  assert.equal(map.get(I.RING_OF_SUFFERING), 26761, "pvpa_zenyte_ring_enchanted");
  assert.equal(map.get(I.GRANITE_RING), 26685, "pvpa_granite_ring");
  assert.equal(map.size, 10, "seers, archers, warrior, berserker, gods, tyrannical, treasonous, suffering, suffering (r), granite");
  assert.ok(!map.has(I.SALVE_AMULET) && !map.has(I.BLACK_MASK) && !map.has(I.SLAYER_HELMET), "owned by their own plugins");
});

test("Ring of the gods + scroll: one scroll used, the ring imbued in place, either way round", () => {
  const I = core.ItemIdentifiers;
  for (const scrollId of [I.SCROLL_OF_IMBUING, I.SCROLL_OF_IMBUING_2]) {
    const ring = item(I.RING_OF_THE_GODS);
    const scroll = item(scrollId);
    const p = player(scroll, ring);
    const event = scrollId === I.SCROLL_OF_IMBUING ? use(p, scroll, ring) : use(p, ring, scroll);
    assert.equal(event.handled, true);
    assert.equal(ring.getId(), 26764);
    assert.equal(p.slots[0], null, "the scroll is used up");
    assert.deepEqual(p.messages, ["You imbue the ring of the gods with the scroll."]);
  }
  const salve = item(I.SALVE_AMULET);
  assert.equal(use(player(item(I.SCROLL_OF_IMBUING), salve), item(I.SCROLL_OF_IMBUING), salve).handled, false);
});

test("Uncharge gives the scroll back on the scroll's form, and leaves other plugins' forms to them", () => {
  const I = core.ItemIdentifiers;
  for (const [name, form] of [["Black mask (i)", 11784], ["Salve amulet(i)", 26763]]) {
    const other = item(form);
    assert.equal(uncharges.get(name)({ player: player(other), item: other }), false, `${name} ${form} falls through`);
  }
  const uncharge = uncharges.get("Ring of the gods (i)");
  assert.ok(uncharge);
  const ring = item(26764);
  const p = player(ring);
  assert.equal(uncharge({ player: p, item: ring }), true);
  assert.equal(prompt.title, "Remove the imbue?");
  prompt.onYes();
  assert.equal(ring.getId(), I.RING_OF_THE_GODS);
  assert.equal(p.slots[1].getId(), I.SCROLL_OF_IMBUING);
});

test("only ordinary rings and scrolls may be converted, including after confirmation", () => {
  const I = core.ItemIdentifiers;
  const presetScroll = item(I.SCROLL_OF_IMBUING, 1, true);
  const scroll = item(I.SCROLL_OF_IMBUING);
  const presetRing = item(I.RING_OF_THE_GODS, 1, true);
  const ring = item(I.RING_OF_THE_GODS);
  const p = player(presetScroll, scroll, presetRing, ring);
  assert.equal(use(p, presetScroll, ring).handled, false);
  assert.equal(use(p, scroll, presetRing).handled, false);
  assert.equal(use(p, scroll, ring).handled, true);
  assert.equal(p.slots[0], presetScroll);
  assert.equal(p.slots[1], null);

  const uncharge = uncharges.get("Ring of the gods (i)");
  prompt = null;
  ring.isPresetItem = () => true;
  assert.equal(uncharge({ player: p, item: ring }), true);
  assert.equal(prompt, null);
  ring.isPresetItem = () => false;
  uncharge({ player: p, item: ring });
  ring.isPresetItem = () => true;
  prompt.onYes();
  assert.equal(p.slots[1], null);
  assert.equal(ring.getId(), 26764);
});
