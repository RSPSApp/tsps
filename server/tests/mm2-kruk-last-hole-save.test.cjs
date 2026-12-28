// Run after `yarn build`: node --test tests/mm2-kruk-last-hole-save.test.cjs
// Kruk's Dungeon remembers the hole passed last across a real save and login, and a failed squeeze in the northern
// corridor returns to it (Wiki, Monkey Madness II: "the last hole they passed"). A save from before the record, with
// only the Agility route's last fork, still returns to hole 3.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("mm2-kruk-last-hole-save");
const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, before, mock, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const LAST_HOLE = "monkey-madness-ii:last-hole";
const ROUTE = "monkey-madness-ii:agility-route";
const STAGE_ARCHER_ASKED = 65;
const HOLE_3_LANDING = [2414, 9193, 1], HOLE_4_LANDING = [2416, 9271, 1];
let core, questNamed, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  new NpcDefinitionLoader().load();
  PM.emitServerStartup({});
  for (const [x, y] of [[2607, 9269], [2595, 9266], [2416, 9271], [2414, 9193]]) core.RegionManager.loadMapFiles(x, y, true);
  ({ questNamed } = require("../plugins/quests/QuestRuntime"));
});
afterEach(async () => {
  mock.restoreAll();
  await leave();
});

const ticks = (count) => { for (let i = 0; i < count; i++) World.process(); };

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
      setImmediate(() => { for (const listener of listeners) listener(1006, ""); });
    },
    disconnect() { this.close(); },
  };
}

async function enter(name) {
  const connection = new ClientConnection(channel());
  connection.inject([{ type: "login", username: name, password: "pw", revision: CachePipeline.getActive().revision, flags: 0 }]);
  await connection.idle();
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  ticks(2);
  return { connection, player };
}

/** Everyone logs out, and their saves are written. */
async function leave() {
  for (const player of [...World.getPlayers()]) player.getSession().getChannel().close();
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 30 && World.getPlayers().sizeReturn() > 0; i++) World.process();
  assert.equal(World.getPlayers().sizeReturn(), 0);
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const goTo = (player, x, y) => { player.moveTo(new core.Location(x, y, 1)); ticks(2); };

/** The squeeze at 2595,9267 fails from the corridor; where the player lands. */
async function failSqueeze(f) {
  goTo(f.player, 2595, 9268);
  mock.method(Math, "random", () => 0.001);
  await f.connection.dispatch([{ type: "object_option", id: 28764, x: 2595, y: 9267, action: "Squeeze-through" }]);
  ticks(12);
  mock.restoreAll();
  return at(f.player);
}

test("the hole passed last is saved, and a failed squeeze after login returns to it", async () => {
  const name = `lasthole${next++}`;
  const first = await enter(name);
  questNamed("Monkey Madness II").setStage(first.player, STAGE_ARCHER_ASKED);
  goTo(first.player, 2607, 9269); // hole 4's pocket
  assert.equal(first.player.getAttribute(LAST_HOLE), 4);
  await leave();
  const again = await enter(name);
  assert.equal(again.player.getAttribute(LAST_HOLE), 4, "kept by the save");
  assert.deepEqual(await failSqueeze(again), HOLE_4_LANDING);
});

test("a save from before the record, with only the last fork's branch, returns to hole 3; one with nothing to hole 4", async () => {
  const name = `oldhole${next++}`, bare = `barehole${next++}`;
  const old = await enter(name);
  questNamed("Monkey Madness II").setStage(old.player, STAGE_ARCHER_ASKED);
  old.player.setAttribute(ROUTE, { northFloor: 2 });
  const none = await enter(bare);
  questNamed("Monkey Madness II").setStage(none.player, STAGE_ARCHER_ASKED);
  await leave();
  const oldAgain = await enter(name);
  assert.equal(oldAgain.player.getAttribute(LAST_HOLE) ?? 0, 0, "no record in the save");
  assert.deepEqual(await failSqueeze(oldAgain), HOLE_3_LANDING);
  const bareAgain = await enter(bare);
  assert.deepEqual(await failSqueeze(bareAgain), HOLE_4_LANDING);
});
