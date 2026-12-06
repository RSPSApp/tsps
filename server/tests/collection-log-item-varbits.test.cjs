// Run after `yarn build`: node --test tests/collection-log-item-varbits.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const Data = require("../plugins/achievements/collectionlog/Data.CollectionLog");
const Progress = require("../plugins/achievements/collectionlog/Progress.CollectionLog");
const ItemVarbits = require("../plugins/achievements/collectionlog/ItemVarbits.CollectionLog");

function progressApi(events) {
  return {
    core,
    persistAttribute() {},
    onPlayerLogin() {},
    onCustomEvent() {},
    getTaskManager: () => ({ submit() {} }),
    emitCustomEvent(name, request) {
      if (name !== "collection-log:item-obtained") return;
      events.push(request);
      ItemVarbits.onItemObtained(request);
    },
  };
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Data({ core });
  Progress(progressApi([]));
  ItemVarbits.init({ core, onPlayerLogin() {}, onCustomEvent() {} });
});

function player(items = {}) {
  const sent = new Map();
  const attributes = new Map([["clog.items", { ...items }]]);
  const sender = {
    sendVarbit: (id, value) => sent.set(id, value),
    sendConfig: (id, value) => sent.set(id, value),
    sendInterfaceRemoval: () => sender,
    sendSubInterface: () => sender,
  };
  return {
    sent,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    sendMessage() {},
    isRegistered: () => true,
  };
}

test("the unambiguous page flags cover the current categories", () => {
  assert.equal(ItemVarbits.pageFlags.length, 31);
  assert.ok(ItemVarbits.pageFlags.some((flag) => flag.category.name === "Volcanic Mine"));
  assert.equal(ItemVarbits.itemFlags.length, 64);
});

test("a complete page sends its flag and an incomplete page sends zero", () => {
  const volcanic = ItemVarbits.pageFlags.find((flag) => flag.category.name === "Volcanic Mine");
  const complete = Object.fromEntries(volcanic.category.items.map((id) => [id, 1]));
  const p = player(complete);
  ItemVarbits.sendFlags(p);
  assert.equal(p.sent.get(volcanic.varbit), 1);
  const other = ItemVarbits.pageFlags.find((flag) => flag.category.name === "Forestry");
  assert.equal(p.sent.get(other.varbit), 0);
});

test("an item varbit follows the obtained quantity", () => {
  const flag = ItemVarbits.itemFlags[0];
  const p = player({ [flag.itemId]: 1 });
  ItemVarbits.sendFlags(p);
  assert.equal(p.sent.get(flag.varbit), 1);
  const empty = player();
  ItemVarbits.sendFlags(empty);
  assert.equal(empty.sent.get(flag.varbit), 0);
});

test("item varbits carry the count, not a 0/1 flag, clamped to their width", () => {
  const flag = ItemVarbits.itemFlags.find((entry) => entry.itemId === 22446); // vial of blood, 16 bits
  assert.ok(flag, "the vial of blood has a count varbit");
  const p = player({ [flag.itemId]: 5261 });
  ItemVarbits.sendFlags(p);
  assert.equal(p.sent.get(flag.varbit), 5261);
  const capped = player({ [flag.itemId]: 70000 });
  ItemVarbits.sendFlags(capped);
  assert.equal(capped.sent.get(flag.varbit), ItemVarbits.varbitMask(flag.varbit));
});

test("every obtain resends the count, including a repeat fill", () => {
  const flag = ItemVarbits.itemFlags[0];
  const p = player({ [flag.itemId]: 1 });
  const events = [];
  Progress(progressApi(events)); // capture the obtain event and route it to ItemVarbits
  assert.equal(Progress.obtain(p, flag.itemId, 1, { silent: true }), false, "already logged: counted, no first fill");
  assert.equal(Progress.obtained(p, flag.itemId), 2);
  assert.deepEqual(events.map((event) => [event.itemId, event.amount]), [[flag.itemId, 2]]);
  assert.equal(p.sent.get(flag.varbit), 2, "the repeat fill's count is sent");
});
