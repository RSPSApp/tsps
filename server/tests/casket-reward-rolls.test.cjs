const assert = require("node:assert/strict");
const { test } = require("node:test");

test("normal casket selection respects weighted boundaries and inclusive quantity ranges", () => {
  const Rolls = require("../plugins/treasuretrails/Rolls.RewardCaskets");
  const table = {out_of: 4, rolls: [1, 3], entries: [
    {item_id: 3, weight: 1, quantity: [1, 1], noted: false},
    {item_id: 5, weight: 3, quantity: [10, 20], noted: true},
  ]};
  assert.deepEqual(Rolls.rollTable(table, 1, () => 0.249999), [{itemId: 3, amount: 1, noted: false}]);
  let values = [0.25, 0];
  assert.deepEqual(Rolls.rollTable(table, 1, () => values.shift()), [{itemId: 5, amount: 10, noted: true}]);
  assert.deepEqual(Rolls.rollTable(table, 1, () => 0.999999), [{itemId: 5, amount: 20, noted: true}]);
});

test("real elite and master pools remain distinct and support zero remaining normal rolls", () => {
  const Rolls = require("../plugins/treasuretrails/Rolls.RewardCaskets");
  assert.deepEqual(Rolls.roll("elite", 4, () => 0.1), Array.from({length: 4}, () => ({itemId: 1079, amount: 1, noted: false})));
  assert.deepEqual(Rolls.roll("master", 7, () => 0.1), Array.from({length: 7}, () => ({itemId: 1434, amount: 1, noted: false})));
  assert.deepEqual(Rolls.roll("elite", 0), []);
  assert.throws(() => Rolls.roll("elite", 7), /roll/i);
  assert.throws(() => Rolls.roll("master", -1), /roll/i);
});

test("ambiguous, incomplete or unresolved reward data cannot produce loot", () => {
  const Rolls = require("../plugins/treasuretrails/Rolls.RewardCaskets");
  for (const entry of [
    {item_id: 3, weight: 3, quantity: [1, 1], noted: false},
    {item_id: null, weight: 4, quantity: [1, 1], noted: false},
    {item_id: 3, weight: 4, quantity_raw: "1; 3", noted: false},
  ]) assert.throws(() => Rolls.rollTable({out_of: 4, rolls: [1, 3], entries: [entry]}, 1), /reward/i);
});

test("a joint outcome grants every listed item on one roll", () => {
  const Rolls = require("../plugins/treasuretrails/Rolls.RewardCaskets");
  const table = { rolls: [1, 1], out_of: 2, entries: [
    { weight: 1, items: [{ item_id: 2436, quantity: [5, 5], noted: true }, { item_id: 2440, quantity: [5, 5], noted: true }] },
    { item_id: 995, quantity: [1, 1], noted: false, weight: 1 },
  ] };
  assert.deepEqual(Rolls.rollTable(table, 1, () => 0), [{ itemId: 2436, amount: 5, noted: true }, { itemId: 2440, amount: 5, noted: true }]);
  assert.deepEqual(Rolls.rollTable(table, 1, () => 0.75), [{ itemId: 995, amount: 1, noted: false }]);
  assert.throws(() => Rolls.rollTable({ ...table, entries: [{ weight: 2, items: [] }] }, 1, () => 0), /Invalid casket reward entry/);
});

test("every imported tier's table rolls, including hard's joint mega-rare outcome", () => {
  const Rolls = require("../plugins/treasuretrails/Rolls.RewardCaskets");
  const tables = require("../data/definitions/clue-caskets.json").tables;
  for (const tier of Object.keys(tables)) assert.ok(Rolls.roll(tier, tables[tier].rolls[0]).length >= tables[tier].rolls[0], tier);
});

test("ordinary and Mimic clue rolls resolve the same catalog row, with Entrana's restrictions preserved", (t) => {
  const RewardCaskets = require("../plugins/treasuretrails/RewardCaskets.plugin");
  const Caskets = require("../plugins/treasuretrails/trails/Caskets.TreasureTrails");
  const events = new Map();
  const outputs = [];
  const player = {};
  const api = {
    onCustomEvent: (name, handler) => events.set(name, handler),
    onItemAction() {},
    emitCustomEvent(name, request) {
      if (name === "rewards:loot-output") {
        outputs.push(request.row);
        if (request.player === player) request.itemId = 1127;
      } else {
        events.get(name)?.(request);
      }
    },
  };
  RewardCaskets.register(api);
  Caskets(api);
  const catalog = { rows: [] };
  api.emitCustomEvent("rewards:loot-catalog", catalog);
  const elite = require("../data/definitions/clue-caskets.json").tables.elite;
  const row = elite.entries.find(entry => entry.item_id === 1079 || entry.items?.some(item => item.item_id === 1079));
  const original = { source: "clue", tier: "elite", kind: "Weapons and armour", itemId: 1079,
    noted: false, maxAmount: 1, chance: row.weight / elite.out_of };
  const request = { player, tier: "elite", rolls: 1 };
  t.mock.method(Math, "random", () => 0.1);
  api.emitCustomEvent("treasure-trails:roll-casket", request);
  const normal = Caskets.roll({ name: "elite" }, { player, rolls: 1 });
  assert.equal(request.handled, true);
  assert.deepEqual(request.drops, [{ itemId: 1127, amount: 1, noted: false }]);
  assert.deepEqual(normal, [...request.drops, { itemId: 19835, amount: 1, noted: false }]);
  assert.equal(outputs.length, 2);
  assert.deepEqual(outputs[0], outputs[1]);
  assert.deepEqual(outputs[0], original);
  assert.deepEqual(catalog.rows.find(row => row.tier === "elite" && row.itemId === 1079), original);
  Caskets.roll({ name: "elite" }, { player, rolls: 1, entrana: true });
  assert.equal(outputs.length, 2);
});
