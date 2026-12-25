// The shell collection and the shells' notes (rsprox local 1003242, ticks 4908-5060; the refusals are the Wiki's).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { Item } = require('../dist/game/model/Item');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { setup, enterDream } = require('./crab-quest-harness.cjs');

const COLLECTION = 34589;
const SHELLS = [34591, 34592, 34593, 34594, 34595, 34596, 34597];

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../dist/game/definition/ObjectDefinition').ObjectDefinition.init();
});

/** A player with a real inventory; `use` runs an item's option as the engine does, by name and option. */
function carrying(...ids) {
  const h = setup();
  h.loadQuest();
  h.setLocation(3200, 3200);
  h.player.animations = [];
  const inventory = new Inventory(h.player);
  ids.forEach((id, slot) => { if (id) inventory.setItem(slot, new Item(id, 1)); });
  h.player.getInventory = () => inventory;
  const held = () => inventory.getItems().filter((item) => item && item.getId() > 0).map((item) => item.getId());
  const use = (option, slot) => {
    const itemId = inventory.getItems()[slot].getId();
    const definition = h.core.ItemDefinition.forId(itemId);
    const handler = h.itemActions.get(definition.getName())?.[option];
    assert.ok(handler, `${definition.getName()} answers ${option}`);
    return handler({ player: h.player, itemId, slot });
  };
  return { h, inventory, held, use };
}

test('every option the cache gives the collection and its shells has a handler', () => {
  const { h } = carrying();
  for (const id of [COLLECTION, ...SHELLS]) {
    const definition = h.core.ItemDefinition.forId(id);
    const options = CacheDefinitions.getItem(id).inventoryActions
      .filter((option) => option && !['Destroy', 'Drop', 'Examine', 'Use'].includes(option));
    assert.ok(options.length > 0, `${id} has options`);
    for (const option of options) assert.ok(h.itemActions.get(definition.getName())?.[option], `${definition.getName()}: ${option}`);
  }
});

test('Unpack puts the first shell in its slot, and Collapse packs the seven back into one', () => {
  const { h, held, use, inventory } = carrying(995, COLLECTION);
  use('Unpack', 1);
  assert.deepEqual(held(), [995, ...SHELLS]);
  assert.deepEqual(h.player.animations, [14415]);
  assert.deepEqual([h.showing().kind, h.showing().text], ['item', 'You unpack your shell collection.']);
  h.next();
  use('Collapse', 4);
  assert.deepEqual(held(), [995, COLLECTION]);
  assert.equal(inventory.getItems()[1].getId(), COLLECTION);
  assert.equal(h.showing().text, 'You pack your shells up.');
});

test('with one of the seven missing, Collapse takes nothing', () => {
  const { h, held, use } = carrying(...SHELLS.slice(1));
  use('Collapse', 0);
  assert.equal(h.showing().text, 'You need all 7 shells to collapse them back down.');
  assert.deepEqual(held(), SHELLS.slice(1));
});

test('Unpack needs room for seven, and is refused beside a bank and in the Wilderness', () => {
  const full = carrying(COLLECTION, ...Array(22).fill(1511));
  full.use('Unpack', 0);
  assert.equal(full.held()[0], COLLECTION, 'five free slots are one short');
  assert.match(full.h.messages.at(-1), /inventory space/);

  const wild = carrying(COLLECTION);
  wild.h.setLocation(3100, 3600);
  wild.use('Unpack', 0);
  assert.deepEqual(wild.held(), [COLLECTION]);
  assert.match(wild.h.messages.at(-1), /^Perhaps the Wilderness isn't/);

  const bank = carrying(COLLECTION);
  const { MapObjects } = bank.h.core;
  const booth = { getDefinition: () => ({ getActions: () => [null, 'Bank', 'Collect'] }) };
  const hash = MapObjects.getHash(3201, 3200, 0);
  const before = MapObjects.mapObjects.get(hash);
  MapObjects.mapObjects.set(hash, [booth]);
  try {
    bank.use('Unpack', 0);
    assert.deepEqual(bank.held(), [COLLECTION]);
    assert.match(bank.h.messages.at(-1), /^Perhaps a bank is not/);
  } finally {
    if (before) MapObjects.mapObjects.set(hash, before); else MapObjects.mapObjects.delete(hash);
  }
});

test('each shell plays its note, the unpacked ones with their own animation', () => {
  const { h, use } = carrying(...SHELLS, 34575, 34582);
  SHELLS.forEach((_, slot) => use('Sound', slot));
  assert.deepEqual(h.player.animations, [14503, 14504, 14505, 14506, 14507, 14508, 14509]);
  assert.deepEqual(h.areaSounds.map(([sound]) => sound), [12142, 12143, 12144, 12145, 12146, 12140, 12141]);
  assert.deepEqual(h.areaSounds[0].slice(3), [6, 16]);
  h.areaSounds.length = 0;
  use('Sound', 7);
  use('Sound', 8);
  assert.deepEqual(h.areaSounds.map(([sound, , , radius]) => [sound, radius]), [[12142, 3], [2128, 3]]);
});

test('a shell on the dream\'s sand plays its note there', () => {
  const h = setup();
  const { at } = enterDream(h, 40);
  const [x, y] = at(3055, 2636);
  const event = { player: h.player, objectId: 62442, clickType: 1, location: { x, y, z: 0 }, definition: { getActions: () => ['Sound'] } };
  for (const fn of h.hooks.objects) fn(event);
  assert.equal(event.handled, true);
  assert.deepEqual(h.areaSounds.at(-1).slice(0, 3), [12142, x, y]);
});

test("destroying the collection or a shell of it says where to get it back (ticks 4972-4998)", () => {
  const notes = require('../plugins/interface/data/destroy-notes.json').items;
  assert.equal(notes.crab_shell_container, 'You can get another from the bottle on Dognose Island.');
  for (let shell = 1; shell <= 7; shell++) assert.equal(notes[`crab_shell_reward_${shell}`], 'You can get more from the bottle on Dognose Island.');
});
