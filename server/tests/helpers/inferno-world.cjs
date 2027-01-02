// One test process with every plugin loaded, real client connections and persistence, and world ticks driven by hand.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach } = require("node:test");

/** `name`: the test file's own, for its save directory. `ready(world)` runs once `core` is there, `goOn` before each test's players leave. */
module.exports = function infernoWorld(name, ready, goOn = () => {}) {
  require("./isolated-plugin-runtime.cjs")(name);
  require("./clean-hook-log.cjs");
  const { Server } = require("../../dist/Server");
  Server.installProductionPathResolver();
  const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
  const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
  const { ClientConnection } = require("../../dist/net/NetworkBuilder");
  const { World } = require("../../dist/game/World");
  const { GameEngine } = require("../../dist/game/GameEngine");
  const { GameConstants } = require("../../dist/game/GameConstants");
  const { NpcDefinitionLoader } = require("../../dist/game/definition/loader/impl/NpcDefinitionLoader");
  const world = { Server, PM, World, connect, client, leave, ticks, saves };
  let next = 0, engine;

  before(async () => {
    await CachePipeline.initialize(path.resolve(__dirname, "../.."));
    require("./without-tutorial-island.cjs")();
    new NpcDefinitionLoader().load();
    const core = world.core = PM.getCoreApi();
    world.I = core.ItemIdentifiers;
    core.ObjectDefinition.init();
    core.RegionManager.init();
    PM.emitServerStartup({});
    engine = new GameEngine();
    engine.scheduleNextRun = () => {}; // ticks are driven by hand
    ready(world);
  });
  afterEach(async () => {
    goOn();
    for (const player of [...World.getPlayers()]) if (player) await leave(player);
    await saves().flush();
  });

  function saves() { return GameConstants.PLAYER_PERSISTENCE; }
  async function ticks(n) { for (let i = 0; i < n; i++) await engine.run(); }
  async function leave(player) {
    player.getSession().getChannel().close();
    for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
    assert.equal(player.isRegistered(), false);
  }

  function connect(name, save) {
    const listeners = [];
    const connection = new ClientConnection({
      kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
      isOpen() { return this.readyState === 1; },
      send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
      close() {
        if (this.readyState !== 1) return;
        this.readyState = 3;
        this.connected = false;
        for (const listener of listeners) listener(1006, "");
      },
      disconnect() { this.close(); },
    });
    connection.pending = {
      username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
      passwordHash: "x", save, loginTokens: null, reconnect: false,
    };
    connection.enterWorld(0, 0);
    return { name, connection, player: connection.player };
  }

  async function client() {
    const { core } = world;
    const f = connect(name.slice(-6) + next++, null), { player } = f;
    PM.emitCustomEvent("account:skip-onboarding", { player });
    player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
    core.RegionManager.loadMapFiles(2496, 5115, true);
    player.moveTo(new core.Location(2496, 5115, 0));
    player.needsPlacement = false;
    await new Promise(resolve => setImmediate(resolve));
    player.getPacketSender().sendInterfaceRemoval();
    player.getInventory().resetItems();
    await ticks(2);
    return f;
  }

  return world;
};
