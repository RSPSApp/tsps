// Run after `yarn build`: node --test tests/deadman-logout-timer.test.cjs
// The 7-second logout timer (interface 228) (DeadmanMode:enabled, a real Deadman character).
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

const Logout = require("../plugins/modes/deadman/Logout.DeadmanMode");
const cycle = (t, n) => t.mock.method(core.World, "getProcessCycle", () => n);

function watch(t, p) {
  const sent = { subs: [], scripts: [] };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendSubInterface", (...a) => { sent.subs.push(a); return sender; });
  t.mock.method(sender, "sendInterfaceScript", (...a) => { sent.scripts.push(a); return sender; });
  t.mock.method(sender, "isSubInterfaceOpen", () => true);
  sent.queued = [];
  t.mock.method(core.World, "queueLogoutRequest", (who) => sent.queued.push(who));
  return sent;
}
const press = (p) => { const r = { player: p, delayed: false }; PM.emitCustomEvent("logout:delay", r); return r.delayed; };
const resume = (p) => PM.emitInterfaceActionClick({ player: p, buttonId: (228 << 16) | 4, action: 0, groupId: 228, childId: 4, handled: false });

test("a Deadman character's logout opens the recorded 7-second interface, and goes through only when the client resumes it", (t) => {
  const p = character(t);
  const sent = watch(t, p);
  cycle(t, 100);
  assert.equal(press(p), true, "held back");
  assert.deepEqual(sent.subs, [[(162 << 16) | 565, 228, 0]]);
  assert.deepEqual(sent.scripts, [[1149, ["before you can logout...", 11, "Running away? Not so fast!", 0]]]);
  cycle(t, 112);
  resume(p);
  assert.deepEqual(sent.queued, [p], "the logout is asked again");
  assert.equal(press(p), false, "and let through this time");
  assert.equal(press(p), true, "a later press waits again");
});

test("resuming early, after moving, or with no timer open does not log out; a main character's logout is not held", (t) => {
  const p = character(t);
  const sent = watch(t, p);
  cycle(t, 100);
  press(p); cycle(t, 105); resume(p);
  assert.deepEqual(sent.queued, [], "too early");
  press(p); p.setLocation(new core.Location(3201, 3200, 0)); cycle(t, 120); resume(p);
  assert.deepEqual(sent.queued, [], "moved");
  resume(p);
  assert.deepEqual(sent.queued, [], "nothing open");
  const main = character(t, [], "main");
  assert.equal(press(main), false);
});

test("a skulled character's chosen teleport waits for the timer and then goes ahead; unskulled it is not held", (t) => {
  const p = character(t);
  const sent = watch(t, p);
  p.setSkullTimer(500);
  const calls = [];
  const request = () => ({ player: p, handled: false, proceed: () => calls.push("proceed"), recheck: () => { calls.push("recheck"); return true; }, refused: () => calls.push("refused") });
  cycle(t, 100);
  const held = request();
  PM.emitCustomEvent("teleport:confirm", held);
  assert.deepEqual(calls, []);
  held.proceed();
  assert.deepEqual(calls, [], "waiting");
  assert.deepEqual(sent.scripts, [[1149, ["before you can teleport...", 11, "Running away? Not so fast!", -1]]]);
  cycle(t, 112);
  resume(p);
  assert.deepEqual(calls, ["recheck", "proceed"]);
  // A resume that fails the recheck, or a replaced timer, is a no.
  calls.length = 0;
  const second = request();
  PM.emitCustomEvent("spell:teleport-confirm", second);
  second.proceed();
  cycle(t, 130);
  p.setLocation(new core.Location(3201, 3200, 0));
  resume(p);
  assert.deepEqual(calls, ["refused"], "moved");
  p.setSkullTimer(0);
  const free = request();
  PM.emitCustomEvent("teleport:confirm", free);
  calls.length = 0;
  free.proceed();
  assert.deepEqual(calls, ["proceed"], "unskulled and not hit: at once");
  p.getCombat().ticksSinceAttacked = () => 1;
  const said = [];
  p.sendMessage = (m) => said.push(m);
  const hit = request();
  PM.emitCustomEvent("teleport:confirm", hit);
  calls.length = 0;
  hit.proceed();
  assert.deepEqual([calls, said], [["refused"], ["You must be out of combat for another 6 seconds to teleport."]]);
});
