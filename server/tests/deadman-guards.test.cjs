// Run after `yarn build`: node --test tests/deadman-guards.test.cjs
// Town protection: guards, wizguards and the attack veto (DeadmanMode:enabled, a real Deadman character).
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
  player.setUsername(`charmguards${next}`);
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

const Guards = require("../plugins/modes/deadman/Guards.DeadmanMode");
const VARROCK = [3213, 3428, 0];
const WILD = [3200, 3700, 0];

function at(p, [x, y, z]) { p.setLocation(new core.Location(x, y, z)); }
function hits(t, p) {
  const taken = [];
  t.mock.method(p.getCombat().getHitQueue(), "addPendingDamage", (list) => { taken.push(...list.map((h) => h.getDamage())); });
  return taken;
}
function world(t, ...players) {
  const list = [...players];
  t.mock.method(core.World, "getPlayers", () => list);
}

test("a skulled Deadman character in Varrock gets a guard that hits for 20% of Hitpoints, 2 more each time, every 2 ticks", (t) => {
  const p = character(t);
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 70, false);
  at(p, VARROCK);
  p.setSkullTimer(500);
  const taken = hits(t, p);
  world(t, p);
  const spawned = [];
  const original = core.NPC;
  Guards._test.tick();
  const state = Guards._test.watched.get(p);
  assert.ok(state?.guard, "a guard was spawned");
  assert.ok([6582, 11203].includes(state.guard.getId()), "Varrock's guard");
  for (let i = 0; i < 5; i++) Guards._test.tick();
  assert.deepEqual(taken, [14, 16, 18], "20% of 70, then +2 each 2 ticks");
  assert.ok(state.wizguardIn > 0 || state.wizguard, "the wizguard has come");
  assert.equal(p.getTimers().has(core.TimerKey.FREEZE), true, "frozen by the wizguard");
  at(p, WILD);
  Guards._test.tick();
  assert.equal(Guards._test.watched.has(p), false, "gone with them");
  const n = taken.length;
  Guards._test.tick();
  assert.equal(taken.length, n);
});

test("not skulled, not in a zone, a main character or Tutorial Island: no guard", (t) => {
  const calm = character(t); at(calm, VARROCK);
  const wild = character(t); at(wild, WILD); wild.setSkullTimer(500);
  const main = character(t, [], "main"); at(main, VARROCK); main.setSkullTimer(500);
  const tutorial = character(t); at(tutorial, [3100, 3100, 0]); tutorial.setSkullTimer(500);
  world(t, calm, wild, main, tutorial);
  for (let i = 0; i < 4; i++) Guards._test.tick();
  assert.equal(Guards._test.watched.size, 0);
});

test("nobody attacks into or out of a guarded zone; outside it, or between main characters, the unit has no say", (t) => {
  const ask = (attacker, target) => { const event = { attacker, target, allow: null }; Guards._test.veto(event); return event.allow; };
  const a = character(t); const b = character(t);
  at(a, VARROCK); at(b, [3213, 3430, 0]);
  assert.equal(ask(a, b), false);
  at(b, WILD);
  assert.equal(ask(a, b), false, "out of a zone");
  assert.equal(ask(b, a), false, "into a zone");
  at(a, [3201, 3700, 0]);
  assert.equal(ask(a, b), null, "both outside");
  const main = character(t, [], "main"); const main2 = character(t, [], "main");
  at(main, VARROCK); at(main2, VARROCK);
  assert.equal(ask(main, main2), null, "two main characters");
  assert.equal(ask(a, { isPlayer: () => false }), null, "an npc");
});
