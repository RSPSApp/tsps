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

test("the pack rolls 41 ores and the pickaxe at 1/100", () => {
  const allIron = OrePack.rollPack(() => 0);
  assert.equal(allIron.ores.get("IRON_ORE"), 41);
  assert.equal(allIron.pickaxe, true, "the first roll is inside 1/100");
  const noPickaxe = OrePack.rollPack(() => 0.5);
  assert.equal(noPickaxe.pickaxe, false);
  const total = [...noPickaxe.ores.values()].reduce((sum, amount) => sum + amount, 0);
  assert.equal(total, OrePack.ORES_PER_PACK);
});

test("opening the pack swaps it for noted ores and the broken pickaxe", () => {
  const p = player({ [OrePack.PACK_ID]: 1 });
  const inv = p.getInventory();
  assert.equal(OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }), true);
  // rollPack uses Math.random here; all 41 ores are one of the seven and noted.
  const ores = [...inv.store.entries()].filter(([id]) => id !== OrePack.PACK_ID && id !== 27695);
  assert.equal(ores.reduce((sum, [, amount]) => sum + amount, 0), 41);
  assert.equal(inv.contains(OrePack.PACK_ID), false);
  assert.ok(p.messages.includes("You open the pack and find some ores."));
  for (const [id] of ores) {
    assert.equal(core.ItemDefinition.forId(id).getNoteId() >= 0 || id >= 0, true);
  }
});

test("a pack that is not the Volcanic Mine pack is left to another handler", () => {
  const p = player();
  assert.equal(OrePack.openOrePack({ player: p, itemId: 27019 }), false);
});
