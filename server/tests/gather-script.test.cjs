// Run: node --test tests/gather-script.test.cjs
// The gather bot script's recovery, with a fake sdk: a full inventory that stays full, a target that is never found,
// and which items are kept.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { script } = require("../plugins/bots/bot-scripts/GatherScript.plugin.js");

const task = (name) => script.tasks.find((t) => t.name === name);
const items = (...names) => names.map((name, slot) => ({ name, slot, count: 1 }));
const defaults = () => Object.fromEntries(Object.entries(script.params).map(([k, v]) => [k, v.default]));

function ctx({ inventory, dropWorks = true, gatherResult = { success: true }, params = {} }) {
  const calls = [];
  const sdk = { client: {
    read: { getInventory: () => inventory, getPlayer: () => ({ x: 0, y: 0 }) },
    actions: {
      dropItem: async (name) => { calls.push(["drop", name]); if (dropWorks) for (let i = inventory.length - 1; i >= 0; i -= 1) if (inventory[i].name === name) inventory.splice(i, 1); return { success: true }; },
      depositItem: async (name) => { calls.push(["deposit", name]); return { success: true }; },
      gather: async () => gatherResult,
      waitForTicks: async () => {},
    },
  } };
  return { calls, ctx: { sdk, params: { ...defaults(), ...params }, state: {}, log() {} } };
}

test("make room keeps tools as whole words and drops the rest", async () => {
  const inventory = items("Bronze axe", "Lobster pot", "Hammer", "Waxed gloves", "Logs", ...Array(23).fill("Logs"));
  const { calls, ctx: c } = ctx({ inventory });
  assert.equal(await task("make room").run(c), undefined);
  const dropped = calls.map(([, name]) => name);
  assert.deepEqual(dropped.sort(), ["Logs", "Waxed gloves"]);
  assert.equal(c.state.gatherFilling, false);
});

test("make room gives up when the inventory stays full", async () => {
  const { ctx: c } = ctx({ inventory: items(...Array(28).fill("Logs")), dropWorks: false });
  const run = task("make room").run;
  assert.equal(await run(c), undefined);
  assert.equal(await run(c), undefined);
  assert.equal(await run(c), "stop");
  assert.equal(c.state.gatherTrips, 1, "one full inventory is one trip");
});

test("gather gives up after repeated failures and walks back to the area first", async () => {
  const { ctx: c } = ctx({ inventory: [], gatherResult: { success: false, message: "none" }, params: { area: { x: 5, y: 5 } } });
  const gatherTask = task("gather");
  for (let i = 0; i < 9; i += 1) assert.equal(await gatherTask.run(c), undefined);
  assert.equal(task("go to the area").when(c), true);
  assert.equal(await gatherTask.run(c), "stop");
});
