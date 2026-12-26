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

// Wiki (PJ timer): that both players are held is "NOT applied in the Bounty Hunter or Deadman Mode worlds".
test("a Deadman character who attacks is not held; a main character is", (t) => {
  t.mock.method(require("../dist/game/definition/WorldDefinition"), "hasGlobalWorldTag", (tag) => tag === "pvp");
  const held = (profile) => {
    const combat = new Combat(at(profile, 3200, 3200));
    combat.holdWith({});
    return combat.holdsOffPvp({ getCombat: () => ({ getAttacker: () => null }) });
  };
  assert.equal(held("main"), true);
  assert.equal(held("deadman"), false);
});

test("an ordinary world attaches nothing", () => {
  attach({ getPluginConfig: () => false, onCustomEvent: () => assert.fail("attached") });
});
