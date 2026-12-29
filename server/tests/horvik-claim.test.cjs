// Run after `yarn build`: node --test tests/horvik-claim.test.cjs
//
// Horvik (2882 at 3229,3438) and the corrupted platebody claim (Transcript:Horvik,
// "Claiming Corrupted Platebody"): an air rune used on him, with a pestle and mortar
// also carried, plays his line, takes the air rune and the pestle and mortar
// ("Horvik quickly takes an air rune and the pestle and mortar in exchange for a
// mysterious platebody.") and gives a corrupted platebody. Real plugins, cache map,
// spawned NPC at his real tile; input goes through ClientConnection item-on-npc
// dispatch, under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("horvik-claim");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HORVIK = 2882, AIR_RUNE = 556, PESTLE = 233, PLATEBODY = 20840;
let core, next = 9995;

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
    core.RegionManager.loadMapFiles(3229, 3438);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

async function actor(t, items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(3228, 3438, 0));
  player.setIndex(next++); player.setUsername("horvik" + next);
  player.setLongUsername(core.Misc.stringToLongBigInt("horvik" + next));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  for (const id of items) player.getInventory().add(new core.Item(id, 1), false);
  const connection = new ClientConnection(channel); connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  const npc = PluginManager.spawnNpc({ id: HORVIK, x: 3229, y: 3438, z: 0, wanderRadius: 0 }, "HorvikClaimTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [], messages = [];
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (m) => { messages.push(m); return sendMessage(m); };
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    core.World.getPlayers().remove(player);
    core.World.getRemoveNPCQueue().push(npc);
  });
  async function drive() {
    for (let i = 0; i < 40; i++) {
      if (core.MultiChatboxPrompt.getPending(player)) break;
      if (!manager.isActive()) {
        for (let j = 0; j < 3; j++) core.World.process();
        if (!manager.isActive()) break;
        continue;
      }
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId();
      const box = group === 193;
      await connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 }]);
      for (let j = 0; j < 4; j++) { core.TaskManager.process(); connection.processTurnPackets(); core.World.process(); }
    }
  }
  async function useOnHorvik(itemId) {
    const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    assert.ok(slot >= 0, `holds ${itemId}`);
    await connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 }]);
    await drive();
  }
  return { player, inv: player.getInventory(), said, messages, useOnHorvik };
}

test("an air rune with pestle and mortar claims the corrupted platebody (Transcript:Horvik)", async (t) => {
  const f = await actor(t, [AIR_RUNE, PESTLE]);
  await f.useOnHorvik(AIR_RUNE);
  assert.deepEqual(f.said, [
    "I've always wondered what would happen if I crushed an air rune. Have this on me.",
  ]);
  assert.ok(f.messages.some((line) => line.includes("Horvik quickly takes an air rune and the pestle and mortar")), f.messages.join(" | "));
  assert.equal(f.inv.getAmount(AIR_RUNE), 0, "the air rune is taken");
  assert.equal(f.inv.getAmount(PESTLE), 0, "the pestle and mortar is taken");
  assert.equal(f.inv.getAmount(PLATEBODY), 1, "the corrupted platebody is received");
});

test("a full pack with stacked air runes still fits the platebody (slots freed per item)", async (t) => {
  const f = await actor(t, [AIR_RUNE, PESTLE]);
  f.inv.adds(AIR_RUNE, 4);
  for (let id = 1000; f.inv.getFreeSlots() > 0; id++) f.inv.adds(id, 1);
  assert.equal(f.inv.getFreeSlots(), 0);
  await f.useOnHorvik(AIR_RUNE);
  assert.deepEqual(f.said, [
    "I've always wondered what would happen if I crushed an air rune. Have this on me.",
  ]);
  assert.equal(f.inv.getAmount(AIR_RUNE), 4, "one air rune taken from the stack");
  assert.equal(f.inv.getAmount(PESTLE), 0, "the pestle and mortar is taken");
  assert.equal(f.inv.getAmount(PLATEBODY), 1, "the corrupted platebody is received");
});

test("an air rune without the pestle and mortar does nothing", async (t) => {
  const f = await actor(t, [AIR_RUNE]);
  await f.useOnHorvik(AIR_RUNE);
  assert.deepEqual(f.said, []);
  assert.equal(f.inv.getAmount(AIR_RUNE), 1, "the air rune stays");
});
