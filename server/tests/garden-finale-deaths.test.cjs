// Run after `yarn build`: node --test tests/garden-finale-deaths.test.cjs
// The Garden of Tranquillity's finale opens three ticks after the click that starts it. A player who has died or been moved
// away by then is not brought back for it. The real shutdown, packets, plugins, map and game engine.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("garden-finale-deaths");
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const STATE = "quest.garden_of_tranquillity.state", FETCH_ROALD = 50, STATUES = [963, 964];
const GARDEN = [3223, 3471, 0], ELSEWHERE = [3232, 3460, 0], RESPAWN = [3222, 3218, 0], FADE_SLOT = (161 << 16) | 1, DEATH_TICKS = 7;
/** The ticks from the click to past the tick the scene opens on (3). */
const TICKS = [0, 1, 2, 3, 4, 5, 6];
let core, engine, exit, roald, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
  core.RegionManager.loadMapFiles(GARDEN[0], GARDEN[1], true);
  roald = PM.spawnNpc({ id: core.NpcIdentifiers.KING_ROALD, x: 3224, y: 3471, z: 0, wanderRadius: 0 }, "GardenFinaleDeaths");
});
beforeEach((t) => { exit = t.mock.method(process, "exit", () => {}); });
after(async () => {
  for (const player of [...World.getPlayers()]) if (player) player.getSession().getChannel().close();
  await ticks(3);
});

const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const where = (player) => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const held = (player) => player.getMovementQueue().isMovementBlocked();
const faded = (player) => player.getPacketSender().getSubInterfaceAt(FADE_SLOT) !== undefined;
const inCopy = (player) => where(player)[0] >= 6400;

/** A player beside King Roald in the garden, both statues up and the king fetched. */
function guest() {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send() { return true; }, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3; this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  const name = `gardener${next++}`;
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.moveTo(new core.Location(...GARDEN));
  player.needsPlacement = false;
  QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "garden_of_tranquillity").setStage(player, FETCH_ROALD);
  const quest = require("../plugins/quests/quests/GardenOfTranquillity.Quest")._test;
  for (const statue of STATUES) quest.vset(player, statue, 2);
  const state = JSON.parse(player.getAttribute(STATE));
  player.setAttribute(STATE, JSON.stringify({ ...state, f: { ...state.f, roald: true } }));
  quest.handleLogout({ player }); // the quest reads its state afresh, as after a login
  PM.emitCustomEvent("account:skip-onboarding", { player });
  PM.emitCustomEvent("gravestones:met-death", { player }); // a first death goes to a Death's Office of their own
  return { connection, player };
}

const talk = ({ connection }) => connection.dispatch([{ type: "npc_option", index: roald.getIndex(), clickType: 1 }]);
const kill = ({ player }) => player.getCombat().getHitQueue().addPendingDamage([new HitDamage(99, HitMask.RED)]);

/** A stop whose saves fail: it is called off, and the world goes on. */
async function stopCalledOff(t) {
  t.mock.method(console, "error", () => {});
  const refused = t.mock.method(GameConstants.PLAYER_PERSISTENCE, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  await Server.gracefulShutdown("test");
  refused.mock.restore();
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}

/** Players who die on each tick from the click on, `into` ticks before the same moment. Returns them at that moment. */
async function dying(intos) {
  const all = intos.flatMap((into) => TICKS.map((fell) => ({ ...guest(), fell, into })));
  await ticks(1);
  for (let left = Math.max(...intos) + Math.max(...TICKS); left >= 0; left--) {
    for (const one of all) {
      if (left === one.fell + one.into) talk(one);
      if (left === one.into) kill(one);
    }
    if (left > 0) await ticks(1);
  }
  for (const { player, fell, into } of all) assert.equal(player.isDyingReturn(), true, `fell at ${fell}, ${into} ticks ago`);
  return all;
}

/** On `tile`, or a step from it: one who dies in the scene can take its last step after the respawn. */
const near = (player, tile) => where(player).every((at, axis) => Math.abs(at - tile[axis]) <= (axis < 2 ? 1 : 0));
const free = (all, tile) => assert.deepEqual(all.filter(({ player }) => !near(player, tile) || held(player) || faded(player)
  || player.isDyingReturn() || player.getHitpoints() <= 0 || player.isUntargetable?.() === true)
  .map(({ player, fell, into }) => ({ fell, into, at: where(player).join(), held: held(player), faded: faded(player) })), []);

/** The king's talk plays the finale again for each. */
async function playsAgain(all) {
  for (const { player } of all) {
    player.moveTo(new core.Location(...GARDEN));
    player.needsPlacement = false;
  }
  await ticks(2);
  all.forEach(talk);
  await ticks(5);
  assert.deepEqual(all.filter(({ player }) => !inCopy(player)).map(({ fell, into }) => ({ fell, into })), []);
}

test("a player who stays is in the finale three ticks after the click", async () => {
  const one = guest();
  await ticks(1);
  talk(one);
  await ticks(3);
  assert.deepEqual([inCopy(one.player), held(one.player)], [false, true]);
  await ticks(1);
  assert.deepEqual([inCopy(one.player), held(one.player)], [true, true]);
});

test("a death on any tick of the finale's start ends at the respawn", async () => {
  const all = await dying([1]);
  await ticks(DEATH_TICKS + 5);
  free(all, RESPAWN);
  await playsAgain(all);
});

test("a death on any tick of the finale's start, and a server stop called off one to six ticks later, ends at the respawn", async (t) => {
  const all = await dying([1, 2, 3, 4, 5, 6]);
  await stopCalledOff(t);
  await ticks(DEATH_TICKS + 5);
  free(all, RESPAWN);
  await playsAgain(all);
});

test("a player something else moves away in the finale's first ticks stays where they were moved", async () => {
  const all = [0, 1, 2].map((fell) => ({ ...guest(), fell, into: 0 }));
  await ticks(1);
  all.forEach(talk);
  for (let tick = 0; tick < 3; tick++) {
    await ticks(1);
    for (const { player, fell } of all) if (fell === tick) player.moveTo(new core.Location(...ELSEWHERE));
  }
  await ticks(5);
  free(all, ELSEWHERE);
  await playsAgain(all);
});
