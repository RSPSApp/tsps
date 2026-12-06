// Run after `yarn build`: node --test tests/volcanic-ore-pack.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const Common = require("../plugins/minigames/volcanicmine/Common.VolcanicMine");
const OrePack = require("../plugins/minigames/volcanicmine/OrePack.VolcanicMine");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Common.init({ core });
});

function inventory(items = {}) {
  const store = new Map(Object.entries(items).map(([id, amount]) => [Number(id), amount]));
  return {
    store,
    contains: (id) => (store.get(id) ?? 0) > 0,
    getFreeSlots: () => 28 - [...store.values()].filter((amount) => amount > 0).length,
    delete: (id, amount) => store.set(id, (store.get(id) ?? 0) - amount),
    adds: (id, amount) => store.set(id, (store.get(id) ?? 0) + amount),
    refreshItems: () => {},
  };
}

function player(items) {
  const messages = [];
  const inv = inventory(items);
  return {
    messages,
    getInventory: () => inv,
    sendMessage: (line) => messages.push(line),
  };
}

test("the pack fills the Wiki's 3,300-point budget within the loot table maximums", () => {
  const cheapest = OrePack.rollPack(() => 0);
  assert.equal(cheapest.ores.get("IRON_ORE"), OrePack.MAX_AMOUNT.IRON_ORE, "the loot table caps iron at 71");
  assert.ok(OrePack.packValue(cheapest.ores) <= OrePack.BUDGET);
  assert.equal(cheapest.pickaxe, true, "the first roll is inside 1/100");
  const noPickaxe = OrePack.rollPack(() => 0.5);
  assert.equal(noPickaxe.pickaxe, false);
  assert.ok([...noPickaxe.ores.values()].reduce((sum, amount) => sum + amount, 0) > 0);
  assert.ok(OrePack.packValue(noPickaxe.ores) <= OrePack.BUDGET);
});

test("a seeded sequence never exceeds the 3,300-point cap or a loot table maximum", () => {
  let seed = 123456789;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let pack = 0; pack < 10000; pack++) {
    const rolled = OrePack.rollPack(random);
    const value = OrePack.packValue(rolled.ores);
    assert.ok(value <= OrePack.BUDGET, `pack ${pack} is worth ${value}`);
    for (const [name, amount] of rolled.ores) {
      assert.ok(amount <= OrePack.MAX_AMOUNT[name], `pack ${pack} has ${amount} ${name}`);
    }
  }
});

test("opening the pack swaps it for noted ores and the broken pickaxe", () => {
  const p = player({ [OrePack.PACK_ID]: 1 });
  const inv = p.getInventory();
  assert.equal(OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }), true);
  const ores = [...inv.store.entries()].filter(([id]) => id !== OrePack.PACK_ID && id !== 27695);
  assert.ok(ores.reduce((sum, [, amount]) => sum + amount, 0) > 0);
  assert.equal(inv.contains(OrePack.PACK_ID), false);
  assert.ok(p.messages.includes("You open the pack and find some ores."));
  for (const [id] of ores) {
    const definition = core.ItemDefinition.forId(id);
    assert.equal(definition.isNoted(), true, `${definition.getName()} is added noted`);
  }
});

test("a full inventory keeps the pack and asks for space", () => {
  const full = { [OrePack.PACK_ID]: 1 };
  for (let id = 1; id <= 27; id++) full[id] = 1;
  const p = player(full);
  const inv = p.getInventory();
  assert.equal(inv.getFreeSlots(), 0);
  assert.equal(OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }), true);
  assert.equal(inv.contains(OrePack.PACK_ID), true, "the pack stays");
  assert.equal(inv.store.size, 28, "nothing is added");
  assert.ok(p.messages.some((line) => /free inventory space/.test(line)));
  assert.equal(p.messages.includes("You open the pack and find some ores."), false);
});

test("the plugin registers the Volcanic Mine pack's Open action", () => {
  let name, actions;
  OrePack.attachOrePack({ onItemAction: (item, handlers) => { name = item; actions = handlers; } });
  assert.equal(name, "Ore pack");
  assert.equal(typeof actions.Open, "function");
  const p = player({ [OrePack.PACK_ID]: 1 });
  assert.equal(actions.Open({ player: p, itemId: OrePack.PACK_ID }), true);
  assert.equal(p.getInventory().contains(OrePack.PACK_ID), false);
});

test("a pack that is not the Volcanic Mine pack is left to another handler", () => {
  const p = player();
  assert.equal(OrePack.openOrePack({ player: p, itemId: 27019 }), false);
});
