// Run after `yarn build`: node --test tests/corsair-curse-kill-kept.test.cjs
// Ithoi's death ends his copy of the hut two ticks later. A player who leaves in those two ticks has still killed him:
// by the logout button, a lost connection, a server stop and one that is called off. The real connection, click, fight,
// save, shutdown and login.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("corsair-curse-kill-kept");
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const KILL_ORDER = 8, KILLED = 9, ITHOI = 7964, STAIRS = 31735, FOOT = [2532, 2833, 0];
let core, engine, next = 0;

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
});
after(async () => {
  for (const player of [...World.getPlayers()]) if (player) player.getSession().getChannel().close();
  await ticks(3);
});

const saves = () => GameConstants.PLAYER_PERSISTENCE;
const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
const stage = (player) => QuestRuntime.getRegisteredQuests().findLast(({ key }) => key === "the_corsair_curse").getStage(player);
const inWorld = ({ player }) => World.getPlayers().get(player.getIndex()) === player;

function enter(name, save) {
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
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main", passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  connection.player.needsPlacement = false;
  return { name, connection, player: connection.player };
}

/** A player up Ithoi's stairs, `waited` ticks after his "Awww!". */
async function killer(waited) {
  const one = enter(`pirate${next++}`, null), { player, connection } = one;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(FOOT[0], FOOT[1], true);
  player.moveTo(new core.Location(...FOOT));
  QuestRuntime.getRegisteredQuests().findLast(({ key }) => key === "the_corsair_curse").setStage(player, KILL_ORDER);
  await ticks(2);
  connection.dispatch([{ type: "object_option", id: STAIRS, x: 2531, y: 2833, clickType: 1 }]);
  const ithoi = () => [...World.getNpcs()].find((npc) => npc?.getId?.() === ITHOI && npc.getOwner?.() === player);
  for (let i = 0; i < 6 && !ithoi(); i++) await ticks(1);
  const npc = ithoi();
  assert.ok(npc, "the climb leads to his fight");
  let cried = false;
  const chat = npc.forceChat.bind(npc);
  npc.forceChat = (text) => { cried ||= text === "Awww!"; return chat(text); };
  npc.appendDeath();
  for (let i = 0; i < 4 && !cried; i++) await ticks(1);
  assert.ok(cried, "he dies");
  await ticks(waited);
  assert.equal(stage(player), KILL_ORDER, "the copy has not ended yet");
  return one;
}

async function gone(one) {
  for (let i = 0; i < 30 && inWorld(one); i++) await ticks(1);
  assert.equal(inWorld(one), false, "left the world");
}
async function again(one, save) {
  const back = enter(one.name, save);
  await ticks(3);
  return back.player;
}
/** The server's own stop; `options.afterPersist` may throw to call it off. Whether the process would have ended. */
async function stop(t, options) {
  const exit = t.mock.method(process, "exit", () => {});
  await Server.gracefulShutdown("test", "exit", options);
  return exit.mock.callCount() > 0;
}

const EXITS = {
  "the logout button": async (t, one) => {
    one.connection.dispatch([{ type: "logout" }]);
    await ticks(1);
    assert.equal(inWorld(one), false, "left at once");
    await saves().flush();
    return again(one, saves().load(one.name));
  },
  "a lost connection": async (t, one) => {
    one.connection.channel.close();
    await ticks(1);
    assert.equal(inWorld(one), false, "left at once");
    await saves().flush();
    return again(one, saves().load(one.name));
  },
  "a server stop": async (t, one) => {
    // This process goes on with them after the stop.
    t.mock.method(core.ObjectManager, "removePluginObjects", () => 0);
    t.mock.method(PM, "removeUnownedPluginNpcs", () => 0);
    assert.equal(await stop(t), true);
    const save = saves().load(one.name); // before the world goes on and saves them once more
    Server.shuttingDown = false;
    saves().resumeSaves();
    one.connection.channel.close();
    await gone(one);
    return again(one, save);
  },
  "a server stop that is called off": async (t, one) => {
    t.mock.method(console, "error", () => {});
    assert.equal(await stop(t, { afterPersist() { throw new Error("called off"); } }), false);
    await ticks(3);
    return one.player;
  },
};

for (const [name, leave] of Object.entries(EXITS)) for (const waited of [0, 1]) {
  test(`${name} ${waited ? "a tick after" : "in the tick of"} Ithoi's death: he stays dead`, async (t) => {
    const player = await leave(t, await killer(waited));
    assert.equal(stage(player), KILLED);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    const at = player.getLocation();
    assert.ok(at.getX() >= 2528 && at.getX() <= 2532 && at.getY() >= 2833 && at.getY() <= 2840, `in the real hut, or at its foot: ${at}`);
    assert.equal(player.getPrivateArea(), null);
    player.getSession().getChannel().close();
    await gone({ player });
  });
}
