// Run after `yarn build`: node --test tests/horvik-claim.test.cjs
//
// Horvik (2882 at 3229,3438) and the corrupted platebody claim (Transcript:Horvik,
// "Claiming Corrupted Platebody"): Talk-to with an air rune and a pestle and mortar
// in the pack plays his claim: he takes the air rune and the pestle and mortar
// ("Horvik quickly takes an air rune and the pestle and mortar in exchange for a
// mysterious platebody.") and gives a corrupted platebody. Without either
// ingredient Talk-to keeps his ordinary shop talk. Real plugins, cache map, spawned
// NPC at his real tile; talks are native clicks through the real dialogue data
// (the dialogue-condition-lines harness), under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("horvik-claim");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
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
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
    core = PM.getCoreApi();
    core.ObjectDefinition.init();
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(3229, 3438);
    PM.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PM.emitServerShutdown({}));

function actor(t, items, osfStage = 0) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(3228, 3438, 0));
  player.setIndex(next++); player.setUsername("horvik" + next);
  player.setLongUsername(core.Misc.stringToLongBigInt("horvik" + next));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  if (osfStage) player.setAttribute("quest.one_small_favour.stage", osfStage);
  for (const id of items) player.getInventory().add(new core.Item(id, 1), false);
  const connection = new ClientConnection(channel); connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  const npc = PM.spawnNpc({ id: HORVIK, x: 3229, y: 3438, z: 0, wanderRadius: 0 }, "HorvikClaimTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [], messages = [];
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (m) => { messages.push(m); return sendMessage(m); };
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    core.World.getPlayers().remove(player);
    core.World.getRemoveNPCQueue().push(npc);
  });
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  async function menu() {
    for (let i = 0; i < 40; i++) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!manager.isActive()) return null;
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId();
      const box = group === 193;
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 });
    }
    return assert.fail(`still talking: ${said.slice(-4).join(" | ")}`);
  }
  async function talk() {
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: HORVIK, clickType: 1, handled: false }), true);
    return menu();
  }
  return { player, inv: player.getInventory(), said, messages, talk };
}

test("Talk-to with air rune and pestle claims the corrupted platebody (Transcript:Horvik)", async (t) => {
  const f = actor(t, [AIR_RUNE, PESTLE]);
  await f.talk();
  assert.deepEqual(f.said, [
    "I've always wondered what would happen if I crushed an air rune. Have this on me.",
  ]);
  assert.ok(f.messages.some((line) => line.includes("Horvik quickly takes an air rune and the pestle and mortar")), f.messages.join(" | "));
  assert.equal(f.inv.getAmount(AIR_RUNE), 0, "the air rune is taken");
  assert.equal(f.inv.getAmount(PESTLE), 0, "the pestle and mortar is taken");
  assert.equal(f.inv.getAmount(PLATEBODY), 1, "the corrupted platebody is received");
});

test("a full pack with stacked air runes still fits the platebody (slots freed per item)", async (t) => {
  const f = actor(t, [AIR_RUNE, PESTLE]);
  f.inv.adds(AIR_RUNE, 4);
  for (let id = 1000; f.inv.getFreeSlots() > 0; id++) f.inv.adds(id, 1);
  assert.equal(f.inv.getFreeSlots(), 0);
  await f.talk();
  assert.deepEqual(f.said, [
    "I've always wondered what would happen if I crushed an air rune. Have this on me.",
  ]);
  assert.equal(f.inv.getAmount(AIR_RUNE), 4, "one air rune taken from the stack");
  assert.equal(f.inv.getAmount(PESTLE), 0, "the pestle and mortar is taken");
  assert.equal(f.inv.getAmount(PLATEBODY), 1, "the corrupted platebody is received");
});

test("during One Small Favour's Horvik favour the quest talk wins over the claim", async (t) => {
  const f = actor(t, [AIR_RUNE, PESTLE], 250);
  await f.talk();
  assert.ok(!f.said.some((line) => line.includes("crushed an air rune")), f.said.join(" | "));
  assert.equal(f.inv.getAmount(AIR_RUNE), 1, "the air rune stays");
  assert.equal(f.inv.getAmount(PESTLE), 1, "the pestle stays");
  assert.equal(f.inv.getAmount(PLATEBODY), 0);
});

test("Talk-to without the pestle and mortar keeps the shop talk and takes nothing", async (t) => {
  const f = actor(t, [AIR_RUNE]);
  await f.talk();
  assert.ok(!f.said.some((line) => line.includes("crushed an air rune")), f.said.join(" | "));
  assert.equal(f.inv.getAmount(AIR_RUNE), 1, "the air rune stays");
  assert.equal(f.inv.getAmount(PLATEBODY), 0);
});
