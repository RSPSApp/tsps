// Run after `yarn build`: node --test tests/deadman-logout-timer-off.test.cjs
// The 7-second logout timer (interface 228) (the ordinary world: DeadmanMode off, even for a character whose profile says deadman).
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
  player.setUsername(`charmlogout${next}`);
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

test("an ordinary world's logout is never held back, whatever the profile", (t) => {
  const p = character(t);
  const r = { player: p, delayed: false };
  PM.emitCustomEvent("logout:delay", r);
  assert.equal(r.delayed, false);
  let queued = 0;
  t.mock.method(core.World, "queueLogoutRequest", () => { queued++; });
  PM.emitInterfaceActionClick({ player: p, buttonId: (228 << 16) | 4, action: 0, groupId: 228, childId: 4, handled: false });
  assert.equal(queued, 0);
});

test("a skulled character's teleport is not held in the ordinary world", (t) => {
  const p = character(t);
  p.setSkullTimer(500);
  const proceed = () => {};
  const request = { player: p, handled: false, proceed, recheck: () => true, refused: () => {} };
  PM.emitCustomEvent("teleport:confirm", request);
  PM.emitCustomEvent("spell:teleport-confirm", request);
  assert.equal(request.proceed, proceed);
  assert.equal(request.handled, false);
});
