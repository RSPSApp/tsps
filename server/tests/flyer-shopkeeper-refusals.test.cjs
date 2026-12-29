// Run after `yarn build`: node --test tests/flyer-shopkeeper-refusals.test.cjs
//
// Showing the Al kharid flyer (7922) to the Al Kharid merchants plays each one's
// expired-voucher refusal (Transcript:Zeke / Louie Legs / Dommik): the player flourishes
// the voucher, the merchant refuses it, and the flyer is not taken. Real plugins, cache
// map, spawned NPCs at their real tiles; input goes through ClientConnection item-on-npc
// dispatch, under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("flyer-shopkeeper-refusals");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const FLYER = 7922;
let core, next = 9980;

before(async () => {
  const worldConfig = require("../dist/game/definition/WorldDefinition");
  const readConfig = worldConfig.readWorldConfig;
  const config = mock.method(worldConfig, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  try {
    await CachePipeline.initialize(path.resolve(__dirname, ".."));
    PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
    core = PluginManager.getCoreApi();
    core.ObjectDefinition.init();
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(3316, 3175);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

async function showFlyer(t, npcId, npcTile, playerTile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...playerTile, 0));
  player.setIndex(next++); player.setUsername("flyer" + next);
  player.setLongUsername(core.Misc.stringToLongBigInt("flyer" + next));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  player.getInventory().add(new core.Item(FLYER, 1), false);
  const connection = new ClientConnection(channel); connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  const npc = PluginManager.spawnNpc({ id: npcId, x: npcTile[0], y: npcTile[1], z: 0, wanderRadius: 0 }, "FlyerRefusalsTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [];
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    core.World.getPlayers().remove(player);
    core.World.getRemoveNPCQueue().push(npc);
  });
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 4; i++) { core.TaskManager.process(); connection.processTurnPackets(); core.World.process(); }
  };
  const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === FLYER);
  await connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId: FLYER, slot, widgetId: 149 << 16 }]);
  for (let i = 0; i < 40; i++) {
    const pending = core.MultiChatboxPrompt.getPending(player);
    if (pending) break;
    if (!manager.isActive()) {
      for (let j = 0; j < 3; j++) core.World.process();
      if (!manager.isActive()) break;
      continue;
    }
    const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
    if (text && said.at(-1) !== text) said.push(text);
    const group = sender.getChatboxGroupId();
    const box = group === 193;
    await send({ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 });
  }
  return { player, said };
}

const REFUSAL = (noun) => [
  `Hi! I have this money${noun} voucher!`,
  "So I see! Unfortunately, it seems to have expired yesterday! Nevermind.",
  "But I only just got it!",
  "I'm sorry, there's nothing I can do.",
  "Goodbye.",
];

test("Zeke refuses the expired flyer (Transcript:Zeke)", async (t) => {
  const f = await showFlyer(t, 2875, [3288, 3190], [3287, 3190]);
  assert.deepEqual(f.said, REFUSAL("-off"));
  assert.equal(f.player.getInventory().getAmount(FLYER), 1, "the flyer is not taken");
});

test("Louie Legs refuses the expired flyer (Transcript:Louie Legs)", async (t) => {
  const f = await showFlyer(t, 2876, [3316, 3175], [3315, 3175]);
  assert.deepEqual(f.said, [
    "Hi! I have this money off voucher!",
    "So I see! Unfortunately it seems to have expired yesterday! Nevermind.",
    "But I only just got it!",
    "I'm sorry, there's nothing I can do.",
    "Goodbye.",
  ]);
  assert.equal(f.player.getInventory().getAmount(FLYER), 1, "the flyer is not taken");
});

test("Dommik refuses the expired flyer (Transcript:Dommik)", async (t) => {
  const f = await showFlyer(t, 2879, [3322, 3194], [3321, 3194]);
  assert.deepEqual(f.said, REFUSAL("-off"));
  assert.equal(f.player.getInventory().getAmount(FLYER), 1, "the flyer is not taken");
});

test("Ranael refuses the expired flyer (Transcript:Ranael)", async (t) => {
  const f = await showFlyer(t, 2878, [3316, 3164], [3315, 3164]);
  assert.deepEqual(f.said, [
    "Hi! I have this money off voucher!",
    "So I see! Unfortunately it seems to have expired yesterday! Nevermind.",
    "But I only just got it!",
    "I'm sorry, there's nothing I can do. Goodbye.",
  ]);
  assert.equal(f.player.getInventory().getAmount(FLYER), 1, "the flyer is not taken");
});
