// Run after `yarn build`: node --test tests/deadman-pvp-flag-off.test.cjs
// With DeadmanMode:enabled off (the default) the Deadman PvP seams have no listener (player:skull-hold only the Abyss's, in
// Runecrafting.plugin.js, which holds no other skull) and the Wilderness and skull rules are unchanged: only inside the Wilderness, 30 minutes, never held, attackable by the ordinary policy.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("deadman-pvp-off");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");

let core;
let serial = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, [x, y]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(serial++); p.setUsername(`dmmoff${serial}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0));
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return p;
}

test("flag off: nothing listens to the Deadman PvP seams", () => {
  for (const name of ["wilderness:attack-policy", "combat:pvp-skull"]) {
    assert.equal(PM.hasCustomEventListeners(name), false, name);
  }
});

test("flag off: a skull needs the Wilderness, lasts the ordinary time and is never held", (t) => {
  const a = player(t, [3100, 3250]), b = player(t, [3100, 3250]); // Draynor, outside the Wilderness
  CombatFactory.handleSkull(a, b);
  assert.equal(a.isSkulled(), false, "no skull outside the Wilderness");
  const wa = player(t, [3100, 3600]), wb = player(t, [3100, 3600]);
  CombatFactory.handleSkull(wa, wb);
  assert.equal(wa.isSkulled(), true);
  assert.equal(wa.getSkullTimer(), core.Misc.getTicks(CombatFactory.PVP_SKULL_SECONDS), "the ordinary skull length");
  const before = wa.getSkullTimer();
  wa.processSkullTimer();
  assert.equal(wa.getSkullTimer(), before - 1, "the countdown is not held");
});
