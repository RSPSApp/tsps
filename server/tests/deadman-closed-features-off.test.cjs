// Run after `yarn build`: node --test tests/deadman-closed-features-off.test.cjs
// Closed features: loot keys, scrying pool, Ferox pool (the ordinary world: DeadmanMode off, even for a character whose profile says deadman).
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
let next = 9500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = {};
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
  player.setUsername(`charmclosed${next}`);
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

const MESSAGE = "That isn't available on this world.";
function click(p, name, option) {
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  const event = { player: p, objectId: 1, clickType: 1, option, handled: false, location: { x: 3200, y: 3200, z: 0 },
    definition: { getName: () => name, getInteractions: () => [option] }, object: { getId: () => 1, getLocation: () => ({ x: 3200, y: 3200, z: 0 }) } };
  PM.emitObjectInteraction(event);
  return { handled: event.handled, sent };
}
const keys = (p) => { const r = { player: p, disabled: false }; PM.emitCustomEvent("loot-keys:disabled", r); return !r.disabled; };
test("nothing is closed in the ordinary world, and loot keys work", (t) => {
  const p = character(t);
  assert.deepEqual(click(p, "Scrying pool", "scry").sent.filter((m) => m === MESSAGE), []);
  assert.deepEqual(click(p, "Pool of Refreshment", "Drink").sent.filter((m) => m === MESSAGE), []);
  assert.equal(keys(p), true);
});
