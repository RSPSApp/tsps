// Run after `yarn build`: node --test tests/inferno-wave-start-logout.test.cjs
// "You can no longer log out at the start of a wave during the Inferno" (Wiki, Inferno): the second click on Logout is
// refused until 20 ticks after the last wave was completed, its line sent once (rsprox 206, 2110, 3960).
// Every plugin loaded, a player who logged in, Logout clicked as a client message, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("inferno-wave-start-logout");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const run = require("../plugins/minigames/inferno/Run.Inferno");

const HELD = "You cannot logout at the start of a wave!";
const REQUESTED = /^<col=ef1020>Your logout request has been received\./;
const COMPLETED = "Wave completed!";
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** A player in the Inferno, their next wave `wave`, as a login back into the run leaves them. */
function enter(t, wave) {
  const name = `zuk${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  // The wait after a hit has its own tests, and would refuse the click after this one lets go.
  t.mock.method(player, "inLogoutCombat", () => false);
  core.RegionManager.loadMapFiles(2270, 5344, true);
  player.moveTo(new core.Location(2270, 5344, 0));
  player.needsPlacement = false;
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  const session = player.getSession();
  const refuse = session.refuseLogout.bind(session);
  session.refuseLogout = (line) => { lines.push(line); return refuse(line); };
  player.setAttribute(run.ATTR_WAVE, wave);
  run.resumeRun({ player });
  return { connection, player, lines };
}

const click = ({ connection }) => connection.dispatch([{ type: "logout" }]);
const inWorld = ({ player }) => player.isRegistered();

function tickUntil(f, done, limit = 60) {
  for (let ticks = 0; ticks < limit; ticks++) {
    if (done()) return;
    f.player.setHitpoints(99);
    World.process();
  }
  assert.fail("it never came");
}

const waveBegins = (f, wave) => tickUntil(f, () => f.lines.some((line) => line.includes(`Wave: ${wave}<`)));

/** Every creature of the wave under way dies; returns the tick of "Wave completed!". */
function finishWave(f) {
  for (const npc of run.sessionOf(f.player).npcs) {
    npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(npc.getHitpoints(), core.HitMask.RED)]);
  }
  const before = f.lines.filter((line) => line === COMPLETED).length;
  tickUntil(f, () => f.lines.filter((line) => line === COMPLETED).length > before);
  return World.getProcessCycle();
}

test("with Logout clicked every tick from a new wave's start, the player leaves 20 ticks after the last one was completed", (t) => {
  const f = enter(t, 2);
  waveBegins(f, 2);
  const completed = finishWave(f);
  waveBegins(f, 3);
  assert.equal(World.getProcessCycle(), completed + 6, "the next wave comes 6 ticks on");
  f.lines.length = 0;
  while (inWorld(f) && World.getProcessCycle() < completed + 40) {
    f.player.setHitpoints(99);
    click(f);
    World.process();
  }
  assert.equal(inWorld(f), false);
  assert.equal(World.getProcessCycle(), completed + 20);
  assert.equal(f.lines.filter((line) => REQUESTED.test(line)).length, 1, "the first click asks for the pause");
  assert.equal(f.lines.filter((line) => line === HELD).length, 1, "the second is refused, and the rest in silence");
  assert.equal(f.player.getAttribute(run.ATTR_WAVE), 3, "the wave they left is repeated");
});

test("the ticks between two waves are held too", (t) => {
  const f = enter(t, 2);
  waveBegins(f, 2);
  finishWave(f);
  click(f);
  World.process();
  click(f);
  World.process();
  assert.equal(inWorld(f), true);
  assert.ok(f.lines.some((line) => REQUESTED.test(line)));
  assert.ok(f.lines.includes(HELD));
});

test("the first wave after a login isn't held: the second click logs out", (t) => {
  const f = enter(t, 2);
  waveBegins(f, 2);
  click(f);
  World.process();
  assert.equal(inWorld(f), true);
  click(f);
  World.process();
  assert.equal(inWorld(f), false);
  assert.ok(!f.lines.includes(HELD));
});

test("a run paused at a requested logout isn't held", (t) => {
  const f = enter(t, 2);
  waveBegins(f, 2);
  click(f);
  World.process();
  finishWave(f);
  click(f);
  World.process();
  assert.equal(inWorld(f), false);
  assert.equal(f.player.getAttribute(run.ATTR_WAVE), 3);
});

test("a client closed at the start of a wave still leaves, and the wave is repeated", (t) => {
  const f = enter(t, 2);
  waveBegins(f, 2);
  finishWave(f);
  waveBegins(f, 3);
  f.connection.dispatch([{ type: "logout" }]);
  World.process();
  f.player.getSession().getChannel().close();
  World.process();
  World.process();
  assert.equal(inWorld(f), false);
  assert.equal(f.player.getAttribute(run.ATTR_WAVE), 3);
});
