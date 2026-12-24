// A bank deposit box through the SDK: openDepositBox, then depositItem / depositAll into it
// (plugins/player-sdk/runtime/PlayerActions.PlayerSdk.js, plugins/objects/BankDepositBooth.plugin.js).
// Run after `yarn build`: node --test tests/player-sdk-deposit-box.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const PORT_SARIM_BOX = [3045, 3236, 0]; // the box is at 3045, 3234
const count = (bot, name) => bot.sdk.client.read.getInventory().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);

test("openDepositBox opens it; depositItem puts an amount in, depositAll the rest", async (t) => {
  const bot = await scenario(t, { at: PORT_SARIM_BOX, inventory: [["Raw shrimps", 5], ["Logs", 3], ["Bronze axe", 1]] });
  const run = await bot.run(async (sdk) => {
    const opened = await sdk.client.actions.openDepositBox();
    const two = await sdk.client.actions.depositItem("Raw shrimps", 1);
    const allLogs = await sdk.client.actions.depositItem("Logs");
    const shrimpsLeft = sdk.client.read.getInventory().filter((i) => i.name === "Raw shrimps").length;
    const rest = await sdk.client.actions.depositAll();
    const closed = await sdk.client.actions.closeBank();
    await sdk.client.actions.waitForTicks(2);
    const reopened = await sdk.client.actions.openDepositBox();
    return { opened, two, allLogs, shrimpsLeft, rest, closed, reopened };
  }, { maxTicks: 60 });
  assert.equal(run.error ?? null, null, run.why);
  assert.equal(run.result.opened.success, true, JSON.stringify(run.result.opened));
  assert.equal(run.result.two.success, true);
  assert.equal(run.result.allLogs.success, true);
  assert.equal(run.result.shrimpsLeft, 4, "Deposit-1 took one");
  assert.equal(run.result.rest.success, true);
  assert.equal(bot.sdk.client.read.getInventory().length, 0, "Deposit inventory emptied it");
  assert.equal(run.result.closed.success, true);
  assert.notEqual(run.result.reopened.message, "The deposit box is open", "closeBank closed the box, so it opened again");
});

test("depositItem with neither the bank nor a deposit box open still fails as before", async (t) => {
  const bot = await scenario(t, { at: PORT_SARIM_BOX, inventory: [["Logs", 1]] });
  const run = await bot.run(async (sdk) => sdk.client.actions.depositItem("Logs"), { maxTicks: 5 });
  assert.deepEqual([run.result.success, run.result.reason], [false, "bank_closed"]);
  assert.equal(count(bot, "Logs"), 1);
});
