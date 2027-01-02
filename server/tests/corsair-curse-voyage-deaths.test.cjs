// Run after `yarn build`: node --test tests/corsair-curse-voyage-deaths.test.cjs
// The Corsair Curse's voyage, both ways, and a passenger who dies on it: the respawn is the death's own, also when a server
// stop that is called off ends the death early. The real shutdown, packets, plugins, map and game engine.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("corsair-curse-voyage-deaths");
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

const INVESTIGATING = 3, FADE_SLOT = (161 << 16) | 1, RESPAWN = [3222, 3218, 0], DEATH_TICKS = 7;
/** The captain, a tile beside him, and the other ship's deck. */
const VOYAGES = {
  "to the cove": { captain: 1064, from: [2911, 3226, 0], to: [2578, 2837, 1] },
  "to Rimmington": { captain: 7980, from: [2575, 2836, 1], to: [2909, 3230, 1] },
};
let core, engine, exit, next = 0;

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
  for (const { captain } of Object.values(VOYAGES)) {
    const row = require("../data/definitions/npc-spawns.json").find(({ id }) => id === captain);
    PM.spawnNpc({ id: captain, x: row.x, y: row.y, z: row.level, wanderRadius: 0 }, "CorsairCurseVoyageDeaths");
  }
});
beforeEach((t) => { exit = t.mock.method(process, "exit", () => {}); });
after(async () => {
  for (const player of [...World.getPlayers()]) if (player) player.getSession().getChannel().close();
  await ticks(3);
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const where = (player) => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const held = (player) => player.getMovementQueue().isMovementBlocked();

/** A passenger beside the captain, in the middle of the quest. */
function passenger({ from, captain }) {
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
  const name = `voyager${next++}`;
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  core.RegionManager.loadMapFiles(from[0], from[1], true);
  player.moveTo(new core.Location(...from));
  player.needsPlacement = false;
  QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "the_corsair_curse").setStage(player, INVESTIGATING);
  PM.emitCustomEvent("account:skip-onboarding", { player });
  PM.emitCustomEvent("gravestones:met-death", { player }); // a first death goes to a Death's Office of their own
  return { connection, player, captain };
}

function travel({ connection, player, captain }) {
  const npc = World.getNpcs().search((one) => one.getId() === captain);
  const op = npc.getCurrentDefinition(player).getActions().indexOf("Travel") + 1;
  assert.ok(op > 0, "the captain offers Travel");
  connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: op }]);
}

/** A stop whose saves fail: it is called off, and the world goes on. */
async function stopCalledOff(t) {
  t.mock.method(console, "error", () => {});
  const refused = t.mock.method(saves(), "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  await Server.gracefulShutdown("test");
  refused.mock.restore();
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
}

/**
 * Passengers who die on each tick from the click to past the landing, `into` ticks before the same moment. Returns them at
 * that moment, each with the tick they died on.
 */
async function dying(voyage, intos) {
  const all = intos.flatMap((into) => [0, 1, 2, 3, 4, 5, 6].map((fell) => ({ ...passenger(voyage), fell, into })));
  await ticks(1);
  for (let left = Math.max(...intos) + 6; left >= 0; left--) {
    for (const one of all) {
      if (left === one.fell + one.into) travel(one);
      if (left === one.into) one.player.getCombat().getHitQueue().addPendingDamage([new HitDamage(99, HitMask.RED)]);
    }
    if (left > 0) await ticks(1);
  }
  for (const { player, fell, into } of all) assert.equal(player.isDyingReturn(), true, `fell at ${fell}, ${into} ticks ago`);
  return all;
}

function respawned(all) {
  const wrong = all.filter(({ player }) => String(where(player)) !== String(RESPAWN) || held(player) || player.isDyingReturn()
    || player.getHitpoints() <= 0 || player.getPacketSender().getSubInterfaceAt(FADE_SLOT) !== undefined);
  assert.deepEqual(wrong.map(({ player, fell, into }) => ({ fell, into, at: where(player).join(), held: held(player) })), []);
}

for (const [name, voyage] of Object.entries(VOYAGES)) {
  test(`${name}: a passenger who lives lands on the other ship, free to walk`, async () => {
    const one = passenger(voyage);
    await ticks(1);
    travel(one);
    await ticks(9);
    assert.deepEqual([where(one.player), held(one.player)], [voyage.to, false]);
  });

  test(`${name}: a death on any tick of it ends at the respawn`, async () => {
    const all = await dying(voyage, [1]);
    await ticks(DEATH_TICKS + 5);
    respawned(all);
  });

  test(`${name}: a death on any tick of it, and a server stop called off one to six ticks later, ends at the respawn`, async (t) => {
    const all = await dying(voyage, [1, 2, 3, 4, 5, 6]);
    await stopCalledOff(t);
    await ticks(DEATH_TICKS + 5);
    respawned(all);
  });
}
