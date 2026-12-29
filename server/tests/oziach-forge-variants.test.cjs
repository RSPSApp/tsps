// Run after `yarn build`: node --test tests/oziach-forge-variants.test.cjs
// Oziach (822 at 3069,3517) after Dragon Slayer I: his talk follows what the player carries
// (Transcript:Oziach). With a draconic visage he offers "Look at this visage." and, for
// 1,250,000 coins, forges it with the anti-dragon shield into a dragonfire shield; with only
// the shield he floats his dragonfire-storage idea; with neither, the plain greeting. Talks
// are native clicks through the real dialogue data (the dialogue-condition-lines harness).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("oziach-forge-variants");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const OZIACH = 822;
let core, next = 9960;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3069, 3517);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("ozy" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3068, 3517, 0)); player.needsPlacement = false;
  PM.emitCustomEvent("quests:admin", { player, action: "complete-all" });
  player.setAttribute("dragon-slayer.oziach-congrats", true);
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = PM.spawnNpc({ id: OZIACH, x: 3069, y: 3517, z: 0, wanderRadius: 0 }, "OziachForgeVariantsTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [], messages = [];
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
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
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: OZIACH, clickType: 1, handled: false }), true);
    return menu();
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(option) + 1 });
    return menu();
  }
  return { player, inv: player.getInventory(), said, messages, talk, choose };
}

const I = () => core.ItemIdentifiers;

test("with a visage and shield, Oziach forges the dragonfire shield for 1,250,000 coins", async (t) => {
  const f = actor(t);
  f.inv.adds(I().DRACONIC_VISAGE, 1);
  f.inv.adds(I().ANTI_DRAGON_SHIELD, 1);
  f.inv.adds(I().COINS, 2000000);
  const options = await f.talk();
  assert.ok(options.includes("Look at this visage."), JSON.stringify(options));
  await f.choose("Look at this visage.");
  assert.ok(f.said.some((line) => line.includes("I'll charge 1,250,000 coins")), f.said.join(" | "));
  await f.choose("Yes, please!");
  assert.ok(f.messages.some((line) => line.includes("Oziach skillfully forges")), f.messages.join(" | "));
  assert.equal(f.inv.getAmount(I().COINS), 750000, "exactly 1,250,000 charged");
  assert.equal(f.inv.getAmount(I().DRACONIC_VISAGE), 0);
  assert.equal(f.inv.getAmount(I().ANTI_DRAGON_SHIELD), 0);
  assert.equal(f.inv.getAmount(I().DRAGONFIRE_SHIELD_2), 1, "the made (uncharged) shield");
});

test("without the fee, the forge takes nothing, gives nothing and says what is needed", async (t) => {
  const f = actor(t);
  f.inv.adds(I().DRACONIC_VISAGE, 1);
  f.inv.adds(I().ANTI_DRAGON_SHIELD, 1);
  f.inv.adds(I().COINS, 1000000);
  await f.talk();
  await f.choose("Look at this visage.");
  await f.choose("Yes, please!");
  assert.equal(f.inv.getAmount(I().COINS), 1000000);
  assert.equal(f.inv.getAmount(I().DRACONIC_VISAGE), 1);
  assert.equal(f.inv.getAmount(I().ANTI_DRAGON_SHIELD), 1);
  assert.equal(f.inv.getAmount(I().DRAGONFIRE_SHIELD_2), 0);
  assert.ok(f.messages.some((line) => line.includes("1,250,000 coins")), f.messages.join(" | "));
  assert.ok(!f.messages.some((line) => line.includes("skillfully forges")), "no success announced");
  assert.ok(!f.said.some((line) => line.includes("There ye go.")), "no success closing line");
});

test("with both visages held, one Yes charges one fee and makes one product", async (t) => {
  const f = actor(t);
  f.inv.adds(I().DRACONIC_VISAGE, 1);
  f.inv.adds(I().SKELETAL_VISAGE, 1);
  f.inv.adds(I().ANTI_DRAGON_SHIELD, 1);
  f.inv.adds(I().COINS, 3000000);
  await f.talk();
  await f.choose("Look at this visage.");
  await f.choose("Yes, please!");
  assert.equal(f.inv.getAmount(I().COINS), 1750000, "exactly one fee of 1,250,000");
  assert.equal(f.inv.getAmount(I().DRAGONFIRE_SHIELD_2), 1, "one dragonfire shield");
  assert.equal(f.inv.getAmount(I().DRAGONFIRE_WARD_2), 0, "no second product");
  assert.equal(f.inv.getAmount(I().SKELETAL_VISAGE), 1, "the other visage is untouched");
  assert.ok(!f.messages.some((line) => line.includes("You'll need an anti-dragon shield")), "no refusal after the one exchange");
  assert.equal(f.messages.filter((line) => line.includes("skillfully forges")).length, 1, "one forge announcement");
});

test("a worn anti-dragon shield is taken in the exchange, with the equipment update sent", async (t) => {
  const f = actor(t);
  f.inv.adds(I().DRACONIC_VISAGE, 1);
  f.inv.adds(I().COINS, 2000000);
  f.player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(I().ANTI_DRAGON_SHIELD, 1));
  const refreshes = [];
  const equipment = f.player.getEquipment();
  const refresh = equipment.refreshItems.bind(equipment);
  t.mock.method(equipment, "refreshItems", (change) => { refreshes.push(change); return refresh(change); });
  await f.talk();
  await f.choose("Look at this visage.");
  await f.choose("Yes, please!");
  assert.equal(f.inv.getAmount(I().COINS), 750000);
  assert.equal(f.inv.getAmount(I().DRACONIC_VISAGE), 0);
  assert.equal(f.player.getEquipment().get(core.Equipment.SHIELD_SLOT)?.getId?.() ?? -1, -1, "worn shield consumed");
  assert.ok(refreshes.some((change) => change === undefined), `plain equipment refresh sent: ${JSON.stringify(refreshes)}`);
  assert.ok(!refreshes.some((change) => change?.equipped === true), "no equip event announced for a removal");
  assert.equal(f.inv.getAmount(I().DRAGONFIRE_SHIELD_2), 1);
});

test("with only the shield, Oziach floats his dragonfire-storage idea", async (t) => {
  const f = actor(t);
  f.inv.adds(I().ANTI_DRAGON_SHIELD, 1);
  const options = await f.talk();
  assert.ok(f.said.some((line) => line.includes("I've got an idea about them things")), f.said.join(" | "));
  assert.ok(options.includes("What's your idea about anti-dragon shields?"), JSON.stringify(options));
  assert.ok(!options.includes("Look at this visage."));
});

test("with neither, the plain post-quest greeting plays", async (t) => {
  const f = actor(t);
  const options = await f.talk();
  assert.deepEqual(f.said, ["Aye, 'tis a fair day, my mighty dragon-slaying friend."]);
  assert.ok(!options.includes("Look at this visage."));
  assert.ok(!options.includes("What's your idea about anti-dragon shields?"));
});
