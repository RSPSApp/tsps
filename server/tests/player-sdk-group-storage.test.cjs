// The Group Ironman group storage through the SDK, from the bank's Group Storage button (plugins/player-sdk/runtime/PlayerActions.PlayerSdk.js,
// plugins/interface/groupstorage/): openGroupStorage, depositToGroupStorage, withdrawFromGroupStorage, saveGroupStorage, getGroupStorage.
// Run after `yarn build`: node --test tests/player-sdk-group-storage.test.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdk-gim-"));
process.env.TSPS_GROUP_STORAGE_FILE = path.join(dir, "storage.json");
const Grouping = require("../plugins/interface/Grouping.plugin");
process.env[Grouping._test.Store.FILE_ENV] = path.join(dir, "groups.json");
const Ironman = require("../plugins/modes/ironman/Common.Ironman");
const { Misc } = require("../dist/util/Misc");
const { scenario } = require("./helpers/scenario.cjs");

const VARROCK_WEST_BANK = [3185, 3436, 0];
const held = (bot, name) => bot.sdk.client.read.getInventory().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);

test("a Group Ironman opens the storage from the bank, deposits, saves, sees it stored, and withdraws", async (t) => {
  const bot = await scenario(t, { at: VARROCK_WEST_BANK, inventory: [["Coins", 100], ["Logs", 5]] });
  Ironman.setMode(bot.player, "group");
  const Groups = Grouping._test.Store;
  const name = Misc.stringToLongBigInt(bot.player.getUsername());
  Groups.create("main", name, 1, true);
  Groups.setPresent("main", name, true);
  const run = await bot.run(async (sdk) => {
    const bank = await sdk.client.actions.openBank();
    const opened = await sdk.client.actions.openGroupStorage();
    const before = sdk.client.queries.getGroupStorage();
    const logs = await sdk.client.actions.depositToGroupStorage("Logs");
    const coins = await sdk.client.actions.depositToGroupStorage("Coins", 10);
    const saved = await sdk.client.actions.saveGroupStorage();
    await sdk.client.actions.waitForTicks(1);
    const stored = sdk.client.queries.getGroupStorage();
    const back = await sdk.client.actions.withdrawFromGroupStorage("Logs", 1);
    await sdk.client.actions.saveGroupStorage(); // moves are kept only by Save
    await sdk.client.actions.waitForTicks(1);
    return { bank, opened, before, logs, coins, saved, stored, back };
  }, { maxTicks: 80 });
  assert.equal(run.error ?? null, null, run.why);
  const r = run.result;
  assert.equal(r.bank.success, true, JSON.stringify(r.bank));
  assert.equal(r.opened.success, true, JSON.stringify(r.opened));
  assert.deepEqual(r.before, []);
  assert.deepEqual([r.logs.success, r.coins.success, r.saved.success], [true, true, true]);
  assert.deepEqual(r.stored.map((item) => [item.name, item.count]).sort(), [["Coins", 10], ["Logs", 5]]);
  assert.equal(r.back.success, true);
  assert.equal(held(bot, "Logs"), 1);
  assert.equal(held(bot, "Coins"), 90);
});

test("not open, or not in a group: the calls say so", async (t) => {
  const bot = await scenario(t, { at: VARROCK_WEST_BANK, inventory: [["Logs", 1]] });
  const run = await bot.run(async (sdk) => ({
    closed: await sdk.client.actions.openGroupStorage(), view: sdk.client.queries.getGroupStorage(), deposit: await sdk.client.actions.depositToGroupStorage("Logs"),
  }), { maxTicks: 20 });
  assert.equal(run.result.closed.reason, "bank_closed");
  assert.equal(run.result.view, null);
  assert.equal(run.result.deposit.reason, "storage_closed");
});
