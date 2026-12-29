// Run after `yarn build`: node --test tests/louie-legs-claim.test.cjs
//
// Louie Legs (2876 at 3316,3175) and the corrupted-legwear claim (Transcript:Louie Legs,
// "Claiming Corrupted Platelegs/Plateskirt"): Talk-to with an acorn and bones in the pack
// (and room for both pieces) plays his claim: he takes the acorn and the bones ("Louie
// quickly takes an acorn and the bones in exchange for some mysterious legwear.") and
// gives corrupted platelegs and a corrupted plateskirt together. Without the ingredients,
// or without the room, Talk-to keeps his ordinary shop talk. Real plugins, cache map,
// spawned NPC at his real tile; talks are native clicks through the real dialogue data
// (the dialogue-condition-lines harness), under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("louie-legs-claim");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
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
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
    core = PM.getCoreApi();
    core.ObjectDefinition.init();
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(3316, 3175);
    PM.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PM.emitServerShutdown({}));

function actor(t, items) {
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
  const npc = PM.spawnNpc({ id: LOUIE, x: 3316, y: 3175, z: 0, wanderRadius: 0 }, "LouieLegsClaimTest");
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
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: LOUIE, clickType: 1, handled: false }), true);
    return menu();
  }
  return { player, inv: player.getInventory(), said, messages, talk };
}

test("Talk-to with acorn and bones claims both legwear pieces (Transcript:Louie Legs)", async (t) => {
  const f = actor(t, [ACORN, BONES]);
  await f.talk();
  assert.deepEqual(f.said, [
    "This is just what I needed for my special secret... err... I've said too much! Take this and get out of here quickly!",
  ]);
  assert.ok(f.messages.some((line) => line.includes("Louie quickly takes an acorn and the bones")), f.messages.join(" | "));
  assert.equal(f.inv.getAmount(ACORN), 0, "the acorn is taken");
  assert.equal(f.inv.getAmount(BONES), 0, "the bones are taken");
  assert.equal(f.inv.getAmount(LEGS), 1, "corrupted platelegs received");
  assert.equal(f.inv.getAmount(SKIRT), 1, "corrupted plateskirt received at the same time");
});

test("a full pack with spare bones still fits both pieces (slots freed per item)", async (t) => {
  const f = actor(t, [ACORN, BONES, BONES, BONES]);
  for (let id = 1000; f.inv.getFreeSlots() > 0; id++) f.inv.adds(id, 1);
  assert.equal(f.inv.getFreeSlots(), 0);
  await f.talk();
  assert.deepEqual(f.said, [
    "This is just what I needed for my special secret... err... I've said too much! Take this and get out of here quickly!",
  ]);
  assert.equal(f.inv.getAmount(ACORN), 0);
  assert.equal(f.inv.getAmount(BONES), 2, "one bones taken, spares kept");
  assert.equal(f.inv.getAmount(LEGS), 1);
  assert.equal(f.inv.getAmount(SKIRT), 1);
});

test("Talk-to without bones keeps the shop talk and takes nothing", async (t) => {
  const f = actor(t, [ACORN]);
  const options = await f.talk();
  assert.deepEqual(f.said, ["Hey, wanna buy some armour?"]);
  assert.ok(options.includes("What have you got?"), JSON.stringify(options));
  assert.equal(f.inv.getAmount(ACORN), 1, "the acorn stays");
});
