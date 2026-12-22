// Run after `yarn build`: node --test tests/deadman-pj-timer.test.cjs
// Deadman's 24-tick single-way PJ window.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Combat } = require("../dist/game/content/combat/Combat");
const attach = require("../plugins/modes/deadman/PjTimer.DeadmanMode");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const at = (profile, x, y) => {
  const { Location } = PM.getCoreApi();
  return { getProfile: () => profile, getLocation: () => new Location(x, y, 0) };
};

test("a Deadman character holds 24 ticks in single-way; a main character keeps the window", () => {
  assert.equal(Combat.pvpPjTimerMs(at("deadman", 3200, 3200), true), 24 * 600);
  assert.equal(Combat.pvpPjTimerMs(at("main", 3200, 3200), true), 16 * 600);
});

test("an ordinary world attaches nothing", () => {
  attach({ getPluginConfig: () => false, onCustomEvent: () => assert.fail("attached") });
});
