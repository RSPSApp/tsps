// Run after `yarn build`: node --test tests/deadman-consume-block.test.cjs
// No eating or drinking for 5 ticks after banking or un-noting outside a safezone (DeadmanMode:enabled, a real Deadman character).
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
  player.setUsername(`charmconsum${next}`);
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

const BREAD = 2309, ATTRIBUTE = "deadman:no-consume-until";
const bank = (p) => PM.emitCustomEvent("bank:withdrawn-items", { player: p, items: [] });
const canEat = (p) => PM.emitCanEat(p, BREAD);
const canDrink = (p) => PM.emitCanDrink(p, 2434);
const cycle = (t, n) => t.mock.method(core.World, "getProcessCycle", () => n);

test("eating and drinking are blocked for 5 ticks after a withdrawal or un-noting outside the towns", (t) => {
  const p = character(t);
  p.setLocation(new core.Location(3200, 3300, 0));
  cycle(t, 100);
  assert.notEqual(canEat(p), false);
  bank(p);
  assert.equal(canEat(p), false);
  assert.equal(canDrink(p), false);
  cycle(t, 104);
  assert.equal(canEat(p), false);
  cycle(t, 105);
  assert.notEqual(canEat(p), false, "free again on the fifth tick");
  PM.emitCustomEvent("bank:unnoted", { player: p, itemId: BREAD, count: 3 });
  assert.equal(canDrink(p), false, "un-noting too");
});

test("not in a guarded zone, not for a main character", (t) => {
  const town = character(t);
  town.setLocation(new core.Location(3213, 3428, 0));
  const main = character(t, [], "main");
  main.setLocation(new core.Location(3200, 3300, 0));
  cycle(t, 100);
  bank(town); bank(main);
  assert.notEqual(canEat(town), false, "banking in Varrock");
  town.setLocation(new core.Location(3213, 3428, 1));
  bank(town);
  assert.notEqual(canEat(town), false, "and upstairs: the safezone covers the floor above");
  assert.notEqual(canEat(main), false, "main character");
});

test("closing the bank starts the block too, however long it was open", (t) => {
  const p = character(t);
  p.setLocation(new core.Location(3200, 3300, 0));
  cycle(t, 100);
  p.getBank(0).open();
  cycle(t, 120);
  assert.notEqual(canEat(p), false);
  p.getPacketSender().sendInterfaceRemoval();
  assert.equal(canEat(p), false);
});
