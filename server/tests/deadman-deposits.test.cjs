// Run after `yarn build`: node --test tests/deadman-deposits.test.cjs
// Permanent Deadman's deposit limit after combat (DeadmanMode:enabled, a real Deadman character and bank).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Bank } = require("../dist/game/model/container/impl/Bank");

const COINS = 995;
const RUNE_PLATEBODY = 1127; // high alch 39,000
const SHARK = 385;
let core;
let next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`deposits${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3200, 3300, 0)); // Lumbridge Swamp
  player.setProfile(profile);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

/** Whether depositing `amount` of `id` leaves it out of the inventory. */
function deposits(player, id, amount = 1) {
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.add(new core.Item(id, amount), false);
  Bank.deposit(player, id, 0, amount, true);
  return inventory.getAmount(id) === 0;
}

test("after combat a Deadman character banks nothing worth 20,000 or more outside a safe zone", (t) => {
  const player = character(t);
  assert.equal(deposits(player, RUNE_PLATEBODY), true, "out of combat");
  player.getCombat().ticksSinceAttacked = () => 39;
  assert.equal(deposits(player, RUNE_PLATEBODY), false);
  assert.equal(deposits(player, COINS, 20_000), false);
  assert.equal(deposits(player, COINS, 19_999), true);
  assert.equal(deposits(player, SHARK), true, "cheap items still go in");
  player.setLocation(new core.Location(3213, 3428, 0)); // Varrock
  assert.equal(deposits(player, RUNE_PLATEBODY), true, "a safe zone's bank");
  player.setLocation(new core.Location(3200, 3300, 0));
  player.getCombat().ticksSinceAttacked = () => 40;
  assert.equal(deposits(player, RUNE_PLATEBODY), true, "24 seconds later");
  player.getCombat().ticksSinceSwing = () => 0;
  assert.equal(deposits(player, RUNE_PLATEBODY), false, "attacking counts too");
});

test("an ordinary character is not limited", (t) => {
  const player = character(t, "main");
  player.getCombat().ticksSinceAttacked = () => 0;
  assert.equal(deposits(player, RUNE_PLATEBODY), true);
});

test("Deposit inventory refuses with one line, and a looting bag or rune pouch is no way round", (t) => {
  const player = character(t);
  player.getCombat().ticksSinceAttacked = () => 0;
  const said = [];
  player.sendMessage = (line) => said.push(line);
  const inventory = player.getInventory();
  inventory.resetItems();
  for (let i = 0; i < 3; i++) inventory.add(new core.Item(RUNE_PLATEBODY, 1), false);
  for (let slot = 0; slot < 3; slot++) PM.emitCanBankItem(player, inventory.getItems()[slot], { container: inventory, slot, bulk: true });
  assert.equal(said.length, 1, "one line for the whole click");
  const next = core.World.getProcessCycle() + 1;
  t.mock.method(core.World, "getProcessCycle", () => next);
  PM.emitCanBankItem(player, new core.Item(RUNE_PLATEBODY, 1));
  assert.equal(said.length, 2, "the next click says it again");

  const Pouch = require("../plugins/items/runepouch/Common.RunePouch");
  const { bankAll } = require("../plugins/items/runepouch/Bank.RunePouch")._test;
  const BLOOD_RUNE = 565;
  t.mock.method(Pouch, "refreshBank", () => {});
  inventory.resetItems();
  Pouch.setSlots(player, [{ id: BLOOD_RUNE, amount: 16_000 }]);
  const before = Pouch.bankAmount(player, BLOOD_RUNE);
  bankAll(player);
  assert.equal(Pouch.bankAmount(player, BLOOD_RUNE), before, "the pouch keeps its runes");
});
