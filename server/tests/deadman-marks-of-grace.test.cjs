// Run after `yarn build`: node --test tests/deadman-marks-of-grace.test.cjs
// Nimbleness: five marks of grace per lap (DeadmanMode:enabled, a real Deadman character).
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
  player.setUsername(`charmmarks-${next}`);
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

const spawn = (p) => { const s = { player: p, location: null, items: [[11849, 1]] }; PM.emitCustomEvent("agility:mark", s); return s.items; };

test("Nimbleness turns the lap's one mark of grace into five; nothing else changes", (t) => {
  assert.deepEqual(spawn(character(t)), [[11849, 1]], "no charm");
  assert.deepEqual(spawn(character(t, [NIMBLENESS])), [[11849, 5]]);
  assert.deepEqual(spawn(character(t, [ACCUMULATION])), [[11849, 1]], "another charm");
  assert.deepEqual(spawn(character(t, [NIMBLENESS], "main")), [[11849, 1]], "not a Deadman character");
  const coins = { player: character(t, [NIMBLENESS]), location: null, items: [[11849, 1], [995, 7]] };
  PM.emitCustomEvent("agility:mark", coins);
  assert.deepEqual(coins.items, [[11849, 5], [995, 7]]);
});
