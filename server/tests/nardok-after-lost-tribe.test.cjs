// Run after `yarn build`: node --test tests/nardok-after-lost-tribe.test.cjs
// Nardok (996 at 3324,9607) refuses surface-dwellers before The Lost Tribe, and after
// completing it pitches his bone weapons and opens Nardok's Bone Weapons on "I might be."
// (Transcript:Nardok, "after-the-lost-tribe"; rsprox 3187 rev 232 ticks 1677-1679, world
// 367, plays the pitch line). Talks are native clicks through the real dialogue data
// (the dialogue-condition-lines harness), under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("nardok-after-lost-tribe");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const NARDOK = 996;
let core, next = 9995;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3324, 9607);
  PM.emitServerStartup({});
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  core.ShopManager.initialize();
});
after(() => PM.emitServerShutdown({}));

function actor(t, complete) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("nardok" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3323, 9607, 0)); player.needsPlacement = false;
  core.World.getPlayers().add(player);
  if (complete) PM.emitCustomEvent("quests:admin", { player, action: "complete-all" });
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = PM.spawnNpc({ id: NARDOK, x: 3324, y: 9607, z: 0, wanderRadius: 0 }, "NardokAfterLostTribeTest");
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
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: NARDOK, clickType: 1, handled: false }), true);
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

test("before The Lost Tribe, Nardok refuses surface-dwellers", async (t) => {
  const f = actor(t, false);
  await f.talk();
  assert.deepEqual(f.said, ["You ain't getting nuthin' off me, surface-dweller!"]);
});

test("after The Lost Tribe, Nardok pitches his weapons and opens the shop (rsprox 3187 ticks 1677-1679)", async (t) => {
  const f = actor(t, true);
  const options = await f.talk();
  assert.deepEqual(f.said, ["Psst... wanna buy some weapons?"]);
  assert.ok(options.includes("What have you got?"), JSON.stringify(options));
  await f.choose("What have you got?");
  assert.ok(f.said.some((line) => line.includes("normal bone club and bone spear")), f.said.join(" | "));
  await f.choose("I might be.");
  assert.equal(core.ShopManager.getOpenShop(f.player)?.name, "Nardok's Bone Weapons");
});
