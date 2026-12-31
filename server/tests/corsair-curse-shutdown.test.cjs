// The world resumes after persistence. The telescope still owns its actors and
// must respect a new movement hold when the server starts processing turns again.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("corsair-curse-shutdown");
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Runtime = require("../plugins/quests/QuestRuntime");

test("a cancelled shutdown during the telescope keeps the pack and respects a later hold", async (t) => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  const core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2528, 2836, true);
  PluginManager.emitServerStartup({});
  const channel = { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {} };
  const connection = new ClientConnection(channel);
  const name = "corsairtest";
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true,
    profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const player = connection.player;
  PluginManager.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise(resolve => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.moveTo(new core.Location(2528, 2836, 1));
  player.setNeedsPlacement(false);
  const inventory = player.getInventory();
  inventory.resetItems();
  const items = [952, 590, 21837];
  for (const id of items) inventory.adds(id, 1);
  const quest = Runtime.getRegisteredQuests().find(entry => entry.key === "the_corsair_curse");
  quest.setStage(player, 3);
  player.setAttribute("quest.the_corsair_curse.cabinboy", 1);
  const api = PluginManager.createApi("CorsairShutdownTest");
  Runtime.startTranscript(api, player, 7961, "The Corsair Curse", "colin-s-curse-using-ithoi-s-telescope");
  player.getDialogueManager().advance();
  function tick(count) {
    for (let i = 0; i < count; i++) {
      core.TaskManager.process();
      core.World.getAddNPCQueue().splice(0).forEach(npc => core.World.getNpcs().add(npc));
      player.resetUpdating();
    }
  }
  tick(5);
  // Other plugins also create private NPCs for a new account. Bugs is the telescope's only actor.
  const bugs = () => [...core.World.getNpcs()].filter(npc => npc?.isRegistered()
    && npc.getOwner() === player && npc.getId() === 7969);
  assert.equal(bugs().length, 1);
  const exit = t.mock.method(process, "exit", () => {});
  const reason = await new Promise(onCancelled => Server.shutdown("test", {
    afterPersist() { throw new Error("stay online"); }, onCancelled,
  }));
  assert.equal(reason, "stay online");
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(GameConstants.PLAYER_PERSISTENCE.listSnapshots(name, 1)[0].reason, "shutdown");
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true);
  tick(25);
  assert.equal(movement.isMovementBlocked(), true);
  assert.equal(player.getAttribute("quest.the_corsair_curse.cabinboy"), 1);
  assert.equal(player.getAttribute("corsair-curse:scene-exit"), null);
  assert.equal(bugs().length, 0);
  assert.deepEqual(items.map(id => inventory.getAmount(id)), [1, 1, 1]);
  assert.equal(core.World.getItems().filter(item => item.getOwner() === name && items.includes(item.getItem().getId())).length, 0);
  PluginManager.emitPlayerLogout({ player, username: name });
  await GameConstants.PLAYER_PERSISTENCE.flush();
});
