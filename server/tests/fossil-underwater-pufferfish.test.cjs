// Run after `yarn build`: node --test tests/fossil-underwater-pufferfish.test.cjs
// Catching a pufferfish by hand on a real dive (rsprox 231/00715): logging in underwater
// begins the dive, which sends the pufferfish selector (varbit 8355) to 3 — the only value
// at which NPC 8670 resolves to the catchable fish — and Catch then puts the fish in the
// pack with the spam line. The fixture never sets the selector itself. Real engine: every
// plugin loaded, a real Player, a real NPC, clicks through the connection dispatch.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS = "1";
process.env.TSPS_CLANS_FILE = path.join(require("./helpers/isolated-plugin-runtime.cjs")("fossil-underwater-pufferfish"), "clans.json");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const AT = [3738, 10279, 1];
const PUFFER_NPC = 8670;

let native;
let nextIndex = 8355;

before(async () => {
  await CachePipeline.initialize();
  native = PluginManager.getCoreApi();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  native.RegionManager.init();
  native.RegionManager.loadMapFiles(AT[0], AT[1]);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function setUp(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername("puffer" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new native.Location(AT[0], AT[1], AT[2]));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = native.NPC.create(PUFFER_NPC, new native.Location(AT[0], AT[1] + 1, AT[2]));
  assert.equal(native.World.getNpcs().add(npc), true);
  t.after(() => {
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    native.TaskManager.cancelTasks(player.getIndex());
    native.TaskManager.cancelTasks(player);
    native.World.getNpcs().remove(npc);
  });
  const sent = { spam: [] };
  const sender = player.getPacketSender();
  const sendTypedMessage = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text) => { sent.spam.push(text); return sendTypedMessage(type, text); });
  const turn = () => {
    player.resetUpdating();
    native.World.processCycle = (native.World.processCycle + 1) & 0x7fffffff;
    native.TaskManager.process();
    connection.processTurnPackets();
    const queue = player.getMovementQueue();
    queue.beginCycle();
    queue.processEntityPursuit();
    if (queue.hasPendingWork()) queue.process();
    native.TaskManager.processWalkTo(player.getIndex());
  };
  return { player, connection, npc, sent, turn };
}

test("login underwater resolves the catchable pufferfish and Catch works (231/00715)", async (t) => {
  const { player, connection, npc, sent, turn } = setUp(t);
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  const actions = npc.getCurrentDefinition(player).getActions();
  const clickType = actions.indexOf("Catch") + 1;
  assert.ok(clickType > 0, `Catch is offered after the dive-entry selector (actions: ${JSON.stringify(actions)})`);
  await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  const puffer = native.ItemIdentifiers.PUFFERFISH;
  for (let n = 0; n < 30 && player.getInventory().getAmount(puffer) === 0; n++) turn();
  assert.equal(player.getInventory().getAmount(puffer), 1, "the pufferfish is in the pack");
  assert.ok(sent.spam.includes("You catch the pufferfish and stuff it in your pack."), "the recorded spam line is sent");
  assert.equal(npc.isVisible(), false, "the fish is gone from the sea floor");

  const other = setUp(t);
  PluginManager.emitPlayerLogin({ player: other.player, username: other.player.getUsername() });
  const catchFish = () => other.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  const held = () => other.player.getInventory().getAmount(puffer);
  await catchFish();
  for (let n = 0; n < 10; n++) other.turn();
  assert.equal(held(), 0, "the next catch waits for the fish to return");
  for (let n = 0; n < 100 && !npc.isVisible(); n++) other.turn();
  assert.ok(npc.isVisible(), "the fish returns");
  await catchFish();
  for (let n = 0; n < 10 && !held(); n++) other.turn();
  assert.equal(held(), 1, "another diver can catch the returning fish");
});
