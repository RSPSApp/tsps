// Run after `yarn build`: node --test tests/wydin-after-hire.test.cjs
// Wydin (2890 at 3014,3204): before Pirate's Treasure he greets shoppers at the food
// store; once the quest is complete his Talk-to is the after-he-hires talk ("Is it nice
// and tidy round the back now?") and "Can I buy something please?" opens the Food Store
// (Transcript:Wydin, "after-he-hires-the-player-during-pirate-s-treasure"). Talks are
// native clicks through the real dialogue data (the dialogue-condition-lines harness),
// under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("wydin-after-hire");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const WYDIN = 2890;
let core, next = 9998, quest;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3014, 3204);
  PM.emitServerStartup({});
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  core.ShopManager.initialize();
  quest = getRegisteredQuests().find((q) => q.key === "pirates_treasure");
});
after(() => PM.emitServerShutdown({}));

function actor(t, { complete = false, employed = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(3013, 3204, 0));
  player.setIndex(next++); player.setUsername("wydin" + next);
  player.setLongUsername(core.Misc.stringToLongBigInt("wydin" + next));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  if (employed) player.setAttribute("pirates-treasure.employment", 2);
  if (complete) quest.setStage(player, 4);
  const connection = new ClientConnection(channel); connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  const npc = PM.spawnNpc({ id: WYDIN, x: 3014, y: 3204, z: 0, wanderRadius: 0 }, "WydinAfterHireTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [];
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
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: WYDIN, clickType: 1, handled: false }), true);
    return menu();
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(option) + 1 });
    return menu();
  }
  return { player, said, talk, choose };
}

test("before the quest, Wydin greets shoppers at the food store", async (t) => {
  const f = actor(t);
  await f.talk();
  assert.deepEqual(f.said, ["Welcome to my food store! Would you like to buy anything?"]);
});

test("after completing the quest, Wydin asks about the tidy back room and sells (Transcript:Wydin)", async (t) => {
  const f = actor(t, { complete: true, employed: true });
  const options = await f.talk();
  assert.deepEqual(f.said, ["Is it nice and tidy round the back now?"]);
  assert.ok(options.includes("Can I buy something please?"), JSON.stringify(options));
  await f.choose("Can I buy something please?");
  assert.equal(core.ShopManager.getOpenShop(f.player)?.name, "Food Store");
});
