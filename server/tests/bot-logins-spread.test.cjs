// Run after `yarn build`: node --test tests/bot-logins-spread.test.cjs
// A bot's login and first turn cost several times an ordinary turn, and a plan logs its bots in together: 200 of them stood the
// world still for seconds. The world lets a few bots in each tick, whoever deployed them, and never makes a player wait for them.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Host = require("../plugins/bots/Host.Bots");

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
function deploy(t, count, prefix) {
  const script = [...Host.scripts().values()].find((each) => each.style !== "director");
  const names = Array.from({ length: count }, (_, i) => `${prefix} ${i}`);
  assert.deepEqual(Host.deploy({ script: script.id, at: AT, names, count }), names);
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

test("a player who logs in behind waiting bots enters the world on the next tick", (t) => {
  const entries = deploy(t, A_TICK * 3, "Ahead");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("Person");
  player.setLongUsername(core.Misc.stringToLongBigInt("Person"));
  player.setAttribute("bot-skip-persistence", true);
  player.getSession().setPlayer(player);
  player.setLocation(new core.Location(AT.x, AT.y, AT.z));
  World.getAddPlayerQueue().push(player);
  t.after(() => player.requestLogout());
  World.process();
  assert.equal(player.isRegistered(), true);
  assert.equal(inWorld(entries).length, A_TICK);
});

test("a bot its plan logs out while it waits never enters the world", (t) => {
  const entries = deploy(t, A_TICK + 2, "Leaver"), last = entries.at(-1);
  Host.remove(last.username);
  for (let i = 0; i < 4; i++) {
    World.process();
    assert.ok(!last.player.isRegistered());
  }
  assert.equal(World.getAddPlayerQueue().includes(last.player), false);
  assert.equal(inWorld(entries).length, A_TICK + 1);
});
