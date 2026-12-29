// Run after `yarn build`: node --test tests/louie-legs-claim.test.cjs
//
// Louie Legs (2876 at 3316,3175) and the corrupted legwear claim (Transcript:Louie Legs,
// "Claiming Corrupted Platelegs/Plateskirt"): an acorn used on him, with bones also carried,
// plays his line, takes the acorn and the bones ("Louie quickly takes an acorn and the bones
// in exchange for some mysterious legwear.") and gives corrupted platelegs or a corrupted
// plateskirt. Real plugins, cache map, spawned NPC at his real tile; input goes through
// ClientConnection item-on-npc dispatch, under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("louie-legs-claim");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const LOUIE = 2876, ACORN = 5312, BONES = 526, LEGS = 20842, SKIRT = 20844;
let core, next = 9990;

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

async function actor(t, items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(3315, 3175, 0));
  player.setIndex(next++); player.setUsername("louie" + next);
  player.setLongUsername(core.Misc.stringToLongBigInt("louie" + next));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  for (const id of items) player.getInventory().add(new core.Item(id, 1), false);
  const connection = new ClientConnection(channel); connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  const npc = PluginManager.spawnNpc({ id: LOUIE, x: 3316, y: 3175, z: 0, wanderRadius: 0 }, "LouieLegsClaimTest");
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
  async function useOnLouie(itemId) {
    const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    assert.ok(slot >= 0, `holds ${itemId}`);
    await connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 }]);
    await drive();
  }
  return { player, inv: player.getInventory(), said, messages, useOnLouie };
}

test("an acorn with bones in hand claims mysterious legwear (Transcript:Louie Legs)", async (t) => {
  const f = await actor(t, [ACORN, BONES]);
  await f.useOnLouie(ACORN);
  assert.deepEqual(f.said, [
    "This is just what I needed for my special secret... err... I've said too much! Take this and get out of here quickly!",
  ]);
  assert.ok(f.messages.some((line) => line.includes("Louie quickly takes an acorn and the bones")), f.messages.join(" | "));
  assert.equal(f.inv.getAmount(ACORN), 0, "the acorn is taken");
  assert.equal(f.inv.getAmount(BONES), 0, "the bones are taken");
  assert.equal(f.inv.getAmount(LEGS), 1, "corrupted platelegs received");
  assert.equal(f.inv.getAmount(SKIRT), 1, "corrupted plateskirt received at the same time");
});

test("a full pack with spare bones still fits both pieces (rsprox-free edge: slots freed per item)", async (t) => {
  const f = await actor(t, [ACORN, BONES, BONES, BONES]);
  // Fill every remaining slot so only the exchange's own freed slots can take the rewards.
  for (let id = 1000; f.inv.getFreeSlots() > 0; id++) f.inv.adds(id, 1);
  assert.equal(f.inv.getFreeSlots(), 0);
  await f.useOnLouie(ACORN);
  assert.deepEqual(f.said, [
    "This is just what I needed for my special secret... err... I've said too much! Take this and get out of here quickly!",
  ]);
  assert.equal(f.inv.getAmount(ACORN), 0);
  assert.equal(f.inv.getAmount(BONES), 2, "one bones taken, spares kept");
  assert.equal(f.inv.getAmount(LEGS), 1, "corrupted platelegs received");
  assert.equal(f.inv.getAmount(SKIRT), 1, "corrupted plateskirt received");
});

test("an acorn without bones does nothing", async (t) => {
  const f = await actor(t, [ACORN]);
  await f.useOnLouie(ACORN);
  assert.deepEqual(f.said, []);
  assert.equal(f.inv.getAmount(ACORN), 1, "the acorn stays");
});
