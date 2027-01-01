// Run after `yarn build`: node --test tests/bot-logins-spread.test.cjs
// A bot's login and first turn cost several times an ordinary turn, and a plan logs its bots in together: 200 of them stood the
// world still for seconds. The world lets a few bots in each tick, whoever deployed them.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Host = require("../plugins/bots/Host.Bots");
const Control = require("../plugins/bots/Control.Bots");

const A_TICK = GameConstants.BOT_LOGINS_PER_TICK;
const AT = { x: 3222, y: 3218, z: 0 };
let World;
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  World = core.World;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** Bots on a script through the real host; their script does not play. */
function deploy(t, count, prefix, setup) {
  const script = [...Host.scripts().values()].find((each) => each.style !== "director");
  const names = Array.from({ length: count }, (_, i) => `${prefix} ${i}`);
  assert.deepEqual(Host.deploy({ script: script.id, at: AT, names, count, setup }), names);
  const entries = names.map((name) => Host.entryOf(name));
  for (const entry of entries) entry.held = true;
  t.after(() => {
    for (const { username, player } of entries) {
      if (Host.host.entries.has(username)) Host.remove(username);
      else if (player.isRegistered()) player.requestLogout();
    }
    for (let i = 0; i < 40 && entries.some(({ player }) => player.isRegistered()); i++) World.process();
  });
  return entries;
}

const inWorld = (entries) => entries.filter(({ player }) => player.isRegistered()).map(({ username }) => username);

test("bots a plan logs in together come in a few a tick, in their order, and their logins finish a few a tick", (t) => {
  const finished = [], emit = PM.emitCustomEvent;
  PM.emitCustomEvent = function (name, event) {
    if (name === "player:bootstrap-complete") finished.push(event.username);
    return emit.call(this, name, event);
  };
  t.after(() => { PM.emitCustomEvent = emit; });
  const entries = deploy(t, A_TICK * 2 + 3, "Spread"), names = entries.map(({ username }) => username);
  let before = 0;
  for (let tick = 1; tick <= 3; tick++) {
    World.process();
    assert.deepEqual(inWorld(entries), names.slice(0, tick * A_TICK));
    assert.ok(finished.length - before <= A_TICK, `${finished.length - before} logins finished in one tick`);
    before = finished.length;
  }
  World.process();
  assert.deepEqual(finished, names);
});

test("a setup given to a bot in line to log in comes after its row's own", (t) => {
  const last = deploy(t, A_TICK + 1, "Setup", { skills: { mining: 20 } }).at(-1);
  World.process();
  assert.ok(!last.player.isRegistered());
  Control.actions.setup({ username: last.username, setup: { skills: { mining: 40 } } });
  for (let i = 0; i < 2; i++) World.process();
  assert.ok(last.player.isRegistered());
  assert.equal(last.player.getSkillManager().getMaxLevel(core.Skill.MINING), 40);
});

test("a setup that fails when a bot logs in stops neither its login nor the turns of the bots after it", (t) => {
  const finished = [], emit = PM.emitCustomEvent;
  PM.emitCustomEvent = function (name, event) {
    if (name === "player:bootstrap-complete") finished.push(event.username);
    return emit.call(this, name, event);
  };
  t.after(() => { PM.emitCustomEvent = emit; });
  const entries = deploy(t, 3, "Failing");
  const full = { inventory: Array.from({ length: 28 }, () => "Bronze axe") };
  Control.actions.setup({ username: entries[0].username, setup: full });
  assert.equal(Control.actions.setup({ username: entries[0].username, setup: { ensure: ["Bronze pickaxe"] } }).pending, true);
  for (let i = 0; i < 2; i++) World.process();
  assert.match(entries[0].lastError, /room/);
  assert.deepEqual(finished, entries.map(({ username }) => username));
});

test("a bot its plan logs out while it waits never enters the world, at the front of the line or further back", (t) => {
  const entries = deploy(t, A_TICK * 2 + 3, "Leaver");
  World.process();
  const left = [entries[A_TICK], entries.at(-1)], added = [], { add } = World.getPlayers();
  t.after(() => { delete World.getPlayers().add; });
  World.getPlayers().add = function (player, ...rest) { added.push(player.getUsername()); return add.call(this, player, ...rest); };
  for (const { username } of left) Host.remove(username);
  for (let i = 0; i < 4; i++) World.process();
  const stay = entries.filter((entry) => !left.includes(entry)).map(({ username }) => username);
  assert.deepEqual(added, stay.slice(A_TICK));
  assert.deepEqual(inWorld(entries), stay);
  assert.ok(!left.some(({ player }) => World.getAddPlayerQueue().includes(player) || World.getRemovePlayerQueue().includes(player)));
});
