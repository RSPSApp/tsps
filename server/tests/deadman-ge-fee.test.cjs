// Run after `yarn build`: node --test tests/deadman-ge-fee.test.cjs
// Grand Exchange: no convenience fee (DeadmanMode:enabled, a real Deadman character).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const realRandom = Math.random;
let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real character of `profile` with no PvP protection left, holding `charms`. */
function character(t, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`charmge-fee${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  for (const id of charms) player.getInventory().add(new core.Item(id), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const GE = require("../plugins/interface/GrandExchange.plugin");
const SCIMITAR = 1333;
function sell(p) {
  GE._test.start(p, true, 0, SCIMITAR);
  const offer = GE._test.getOffer(p);
  return { ...offer, quantity: 10, traded: 1_000_000, total: 1_000_000 };
}

test("a Deadman character's sell offer pays no convenience fee; a main character's pays the 2%", (t) => {
  const dmm = sell(character(t));
  assert.equal(dmm.feeFree, true);
  assert.equal(GE._test.tax(dmm), 0);
  const main = sell(character(t, [], "main"));
  assert.equal(main.feeFree, undefined);
  assert.equal(GE._test.tax(main), 20_000);
});

test("a fee-free offer is drawn with a 0 tax rate; a main character's with 2%", (t) => {
  assert.equal(GE._test.taxRate(sell(character(t))), 0);
  assert.equal(GE._test.taxRate(sell(character(t, [], "main"))), 20);
});
