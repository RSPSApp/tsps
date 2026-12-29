// Run after `yarn build`: node --test tests/loot-tracker.test.cjs
// The client's loot tracker (LootTracker.plugin.js): an entry is cache script 7197 (loottracker_sourceadd),
// then 7198 (loottracker_lootadd) per item, under the player's next key (rsprox: main-game rooftop laps).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const plugin = require("../plugins/interface/LootTracker.plugin");

const GRACE = 11849;

function fixture() {
  const hooks = { persisted: {} };
  plugin.register({
    persistAttribute: (key, value) => { hooks.persisted[key] = value; },
    onCustomEvent: (name, fn) => { hooks[name] = fn; },
  });
  const attributes = new Map();
  const scripts = [];
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => ({ sendClientScript: (id, ...args) => scripts.push([id, ...args]) }),
  };
  return { hooks, player, scripts, attributes };
}

test("an entry sends 7197 with the source, a new key and its category, then 7198 for each item under that key", () => {
  const { hooks, player, scripts } = fixture();
  hooks["loot-tracker:add"]({ player, source: 27, category: 5, items: [[GRACE, 1]] });
  assert.deepEqual(scripts, [[7197, 27, 1, 5, -1], [7198, 27, 1, GRACE, 1]]);
});

test("a source with nothing found is still added; keys count up whichever source they're for", () => {
  const { hooks, player, scripts } = fixture();
  hooks["loot-tracker:add"]({ player, source: 22, category: 5, items: [] });
  hooks["loot-tracker:add"]({ player, source: 32, category: 11, items: [[1965, 3]] });
  hooks["loot-tracker:add"]({ player, source: 22, category: 5 });
  assert.deepEqual(scripts, [[7197, 22, 1, 5, -1], [7197, 32, 2, 11, -1], [7198, 32, 2, 1965, 3], [7197, 22, 3, 5, -1]]);
});

test("the next key is kept with the player from 1, so it carries on across sessions as live's does", () => {
  const { hooks, player, scripts, attributes } = fixture();
  assert.equal(hooks.persisted["loot-tracker:next-key"], 1);
  attributes.set("loot-tracker:next-key", 48404);
  hooks["loot-tracker:add"]({ player, source: 27, category: 5 });
  assert.deepEqual(scripts, [[7197, 27, 48404, 5, -1]]);
  assert.equal(attributes.get("loot-tracker:next-key"), 48405);
});

test("an entry without a player, source or category sends nothing", () => {
  const { hooks, player, scripts } = fixture();
  hooks["loot-tracker:add"]({ player, category: 5 });
  hooks["loot-tracker:add"]({ player, source: 27 });
  hooks["loot-tracker:add"]({ source: 27, category: 5 });
  assert.deepEqual(scripts, []);
});

test("NPC loot without a kill (a pickpocket) is script 7192 per item under the player's next key, from the same count", () => {
  const { hooks, player, scripts } = fixture();
  hooks["loot-tracker:add"]({ player, source: 22, category: 5, items: [] });
  hooks["loot-tracker:add-npc"]({ player, npcId: 5730, items: [[5318, 3], [5096, 1]] });
  hooks["loot-tracker:add-npc"]({ player, npcId: 3106, items: [[22521, 1], [995, 0]] });
  hooks["loot-tracker:add-npc"]({ player, npcId: 3106, items: [] });
  assert.deepEqual(scripts, [[7197, 22, 1, 5, -1], [7192, 5730, 2, 5318, 3], [7192, 5730, 2, 5096, 1], [7192, 3106, 3, 22521, 1]]);
});

test("loc loot (a stall) is script 7193 with the loc, a key and its category, then 7194 per item, from the same count", () => {
  const { hooks, player, scripts } = fixture();
  // rsprox 1001517 (rev 241): a herb patch's 7197 took 9363 and the next tin rock's 7193 9364.
  hooks["loot-tracker:add"]({ player, source: 38, category: 11, items: [] });
  hooks["loot-tracker:add-loc"]({ player, locId: 11730, category: 6, items: [[1891, 1]] });
  hooks["loot-tracker:add-npc"]({ player, npcId: 3106, items: [[995, 3]] });
  assert.deepEqual(scripts, [[7197, 38, 1, 11, -1], [7193, 11730, 2, 6, -1], [7194, 11730, 2, 1891, 1], [7192, 3106, 3, 995, 3]]);
});

test("loot from an item: 7195 as it is used, then 7196 for each item under the same key (ea271680 t273, t277)", () => {
  const { hooks, player, scripts, attributes } = fixture();
  attributes.set("loot-tracker:next-key", 69161);
  const source = { player, objId: 3396, category: 3 };
  hooks["loot-tracker:add-obj-source"](source);
  hooks["loot-tracker:add"]({ player, source: 27, category: 5 });
  hooks["loot-tracker:add-obj"]({ player, objId: 3396, key: source.key, items: [[3450, 1], [995, 0]] });
  assert.deepEqual(scripts, [[7195, 3396, 69161, 3, -1], [7197, 27, 69162, 5, -1], [7196, 3396, 69161, 3450, 1]]);
  scripts.length = 0;
  hooks["loot-tracker:add-obj-source"]({ player, category: 3 });
  hooks["loot-tracker:add-obj"]({ player, objId: 3396, items: [[3450, 1]] });
  assert.deepEqual(scripts, [], "nothing without an item or a key");
});

test("loc loot with nothing found, or without a player, loc or category, sends nothing and takes no key", () => {
  const { hooks, player, scripts, attributes } = fixture();
  hooks["loot-tracker:add-loc"]({ player, locId: 11730, category: 6, items: [] });
  hooks["loot-tracker:add-loc"]({ player, locId: 11730, category: 6, items: [[1891, 0]] });
  hooks["loot-tracker:add-loc"]({ player, category: 6, items: [[1891, 1]] });
  hooks["loot-tracker:add-loc"]({ player, locId: 11730, items: [[1891, 1]] });
  hooks["loot-tracker:add-loc"]({ locId: 11730, category: 6, items: [[1891, 1]] });
  assert.deepEqual(scripts, []);
  assert.equal(attributes.get("loot-tracker:next-key"), undefined);
});

test("a loc source takes one shared key and the replacement loc uses it even after another entry", () => {
  const { hooks, player, scripts, attributes } = fixture();
  attributes.set("loot-tracker:next-key", 9364);
  const source = { player, locId: 9010, category: 10 };
  hooks["loot-tracker:add-loc-source"](source);
  assert.equal(source.key, 9364);
  assert.deepEqual(scripts, [[7193, 9010, 9364, 10, -1]]);
  hooks["loot-tracker:add"]({ player, source: 27, category: 5 });
  hooks["loot-tracker:add-loc-item"]({ player, locId: 9011, key: source.key, itemId: 6281, amount: 1 });
  assert.deepEqual(scripts.slice(1), [[7197, 27, 9365, 5, -1], [7194, 9011, 9364, 6281, 1]]);
  assert.equal(attributes.get("loot-tracker:next-key"), 9366);
});

test("invalid loc sources and drops send nothing and take no key", () => {
  const { hooks, player, scripts, attributes } = fixture();
  for (const invalid of [{ player: null }, { locId: -1 }, { locId: 1.5 }, { category: undefined }]) {
    const source = { player, locId: 9010, category: 10, ...invalid };
    hooks["loot-tracker:add-loc-source"](source);
    assert.equal(source.key, undefined);
  }
  for (const invalid of [
    { player: null }, { locId: -1 }, { locId: 1.5 }, { key: undefined }, { key: 0 }, { key: 1.5 },
    { itemId: -1 }, { itemId: 1.5 }, { amount: 0 }, { amount: -1 },
  ]) {
    hooks["loot-tracker:add-loc-item"]({ player, locId: 9011, key: 1, itemId: 6281, amount: 1, ...invalid });
  }
  assert.deepEqual(scripts, []);
  assert.equal(attributes.get("loot-tracker:next-key"), undefined);
});

test("add-loc still sends one source and only valid items in order on the same loc and key", () => {
  const { hooks, player, scripts, attributes } = fixture();
  const entry = { player, locId: 11730, category: 6, items: [[-1, 1], [1891, 1], [995, 0], [995, 3]] };
  hooks["loot-tracker:add-loc"](entry);
  assert.deepEqual(scripts, [[7193, 11730, 1, 6, -1], [7194, 11730, 1, 1891, 1], [7194, 11730, 1, 995, 3]]);
  assert.equal(entry.key, undefined);
  assert.equal(attributes.get("loot-tracker:next-key"), 2);
});
