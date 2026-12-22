// Run after `yarn build`: node --test tests/thessalia-dialogue.test.cjs
// Thessalia's Talk-to through the real dialogue runtime: greeting, menu and returned holiday items.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const GREETING = "Do you want to buy any fine clothes?";
const SHOP = "What have you got?", NO = "No, thank you.";
const SCYTHE_BACK = "Can I have my scythe back?", EARS_BACK = "Can I have my bunny ears back?";
let core, scythe, ears, nextIndex = 9860;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  scythe = core.CacheDefinitions.getObjId("scythe");
  ears = core.CacheDefinitions.getObjId("bunnyears");
});
after(() => PM.emitServerShutdown({}));

function fixture(t, unlocks = []) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername(`thessalia${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3203, 3417));
  const messages = [];
  player.sendMessage = (message) => messages.push(message);
  const connection = new ClientConnection(channel); connection.player = player;
  if (unlocks.length) PM.emitCustomEvent("holiday-rewards:unlock", { player, items: unlocks });
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, messages };
}

const options = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

/** Continues until the next menu or the end, returning the lines shown. */
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 15 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}

async function talk(f) {
  const npcId = core.NpcIdentifiers.THESSALIA;
  const npc = core.NPC.create(npcId, new core.Location(3202, 3417));
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  return readLines(f);
}

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
  return readLines(f);
}

test("a player who never had the holiday items gets one plain greeting and no return options", async (t) => {
  const f = fixture(t);
  assert.deepEqual(await talk(f), [GREETING]);
  assert.deepEqual(options(f), [SHOP, NO]);
});

test("the greeting and menu name exactly the unlocked items the player has lost", async (t) => {
  const cases = [
    [["scythe"], "scythe", [SCYTHE_BACK]],
    [["bunnyears"], "bunny ears", [EARS_BACK]],
    [["scythe", "bunnyears"], "scythe or bunny ears", [SCYTHE_BACK, EARS_BACK]],
  ];
  for (const [unlocks, offered, extra] of cases) {
    const f = fixture(t, unlocks);
    assert.deepEqual(await talk(f), [`${GREETING} Or would you like your ${offered} back?`]);
    assert.deepEqual(options(f), [SHOP, NO, ...extra]);
  }
});

test("an item in the bank, worn or carried is not lost", async (t) => {
  const places = [
    (player) => player.getBank(0).addItem(new core.Item(scythe, 1)),
    (player) => player.getEquipment().setItem(3, new core.Item(scythe, 1)),
    (player) => player.getInventory().addItem(new core.Item(scythe, 1)),
  ];
  for (const place of places) {
    const f = fixture(t, ["scythe"]);
    place(f.player);
    assert.deepEqual(await talk(f), [GREETING]);
    assert.deepEqual(options(f), [SHOP, NO]);
  }
});

test("she hands back one lost item, then no longer offers it", async (t) => {
  for (const [name, id, option] of [["scythe", scythe, SCYTHE_BACK], ["bunnyears", ears, EARS_BACK]]) {
    const f = fixture(t, [name]);
    await talk(f);
    const lines = await choose(f, option);
    assert.ok(lines.includes("Certainly. Here you go."), JSON.stringify(lines));
    assert.equal(f.player.getInventory().getAmount(id), 1);
    await choose(f, NO);
    assert.deepEqual(await talk(f), [GREETING]);
    assert.deepEqual(options(f), [SHOP, NO]);
  }
});

test("a full inventory gets nothing and keeps the item to reclaim", async (t) => {
  const f = fixture(t, ["scythe"]), inventory = f.player.getInventory();
  for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
  await talk(f);
  await choose(f, SCYTHE_BACK);
  assert.equal(inventory.getAmount(scythe), 0);
  assert.ok(f.messages.includes("You don't have enough inventory space to take that."), f.messages.join(" | "));
  inventory.deleteAtSlot(0, 1);
  f.player.closeInterruptibleInterfaces();
  await talk(f);
  await choose(f, SCYTHE_BACK);
  assert.equal(inventory.getAmount(scythe), 1);
});
