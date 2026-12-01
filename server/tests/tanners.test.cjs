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

// Every tanner reaches the tanning interface (group 324) through its own option or its Talk-to
// transcript (Wiki: Tanner, Transcript:Ellis/Sbott/Chouani/Leatherworker/Eodan).
const TANNING = 324;
const tanButton = (row, option) => ({ type: "widget_action", widgetId: (TANNING << 16) | (124 + option * 8 + row), groupId: TANNING, childId: 124 + option * 8 + row, buttonNum: 1 });
const TAN_ALL = 0;
const GREEN_DHIDE_ROW = 4;
let core, nextIndex = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t, npcId, x, y, z = 0) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername(`tanner${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(x, y, z));
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = core.NPC.create(npcId, new core.Location(x + 1, y, z));
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, npc, npcId };
}

function option(f, action) {
  const clickType = f.npc.getCurrentDefinition(f.player).getActions().indexOf(action) + 1;
  assert.ok(clickType > 0, `${action} is a cache option`);
  PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: f.npcId, action, clickType, handled: false });
}

async function dispatch(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await dispatch(f, { type: "dialogue_continue", widgetId, childIndex: choice ?? -1 });
}

/** Talks until a menu (returns its options) or the end of the conversation (null); `lines` collects what was said. */
async function talkToMenu(f, lines = []) {
  for (let i = 0; i < 12; i++) {
    const options = core.MultiChatboxPrompt.getPending(f.player)?.options;
    if (options?.length) return options;
    const current = f.player.getDialogueManager().getCurrent();
    if (!current) return null;
    lines.push(current.getText?.());
    await resume(f);
  }
  return null;
}

async function choose(f, text) {
  const options = await talkToMenu(f);
  const index = options?.indexOf(text) ?? -1;
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options)})`);
  await resume(f, index + 1);
  await talkToMenu(f);
}

function completeChildrenOfTheSun(player) {
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Children of the Sun");
  quest.setStage(player, quest.completionValue);
}

test("Chouani requires Children of the Sun through Trade and Talk-to", async t => {
  const f = fixture(t, core.NpcIdentifiers.CHOUANI, 1371, 3358), I = core.ItemIdentifiers;
  f.player.getInventory().adds(I.COWHIDE, 1);
  option(f, "Trade");
  assert.notEqual(f.player.getInterfaceId(), TANNING);
  option(f, "Talk-to");
  await choose(f, "Yes please.");
  assert.notEqual(f.player.getInterfaceId(), TANNING);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
});

test("Chouani's Trade opens the tanning interface at Sbott's prices", async t => {
  const f = fixture(t, core.NpcIdentifiers.CHOUANI, 1371, 3358), I = core.ItemIdentifiers;
  completeChildrenOfTheSun(f.player);
  f.player.getInventory().adds(I.COINS, 100).adds(I.GREEN_DRAGONHIDE, 1).adds(I.GREEN_DRAGONHIDE, 1);
  option(f, "Trade");
  assert.equal(f.player.getInterfaceId(), TANNING);
  await dispatch(f, tanButton(GREEN_DHIDE_ROW, TAN_ALL));
  assert.equal(f.player.getInventory().getAmount(I.GREEN_DRAGON_LEATHER), 2);
  assert.equal(f.player.getInventory().getAmount(I.COINS), 10, "45 coins a dragonhide, as Sbott");
});

test("Ellis's Talk-to offers to tan the player's hides and opens the interface", async t => {
  const f = fixture(t, core.NpcIdentifiers.ELLIS, 3275, 3193), I = core.ItemIdentifiers;
  f.player.getInventory().adds(I.COINS, 10).adds(I.COWHIDE, 1).adds(I.COWHIDE, 1);
  option(f, "Talk-to");
  const lines = [];
  const options = await talkToMenu(f, lines);
  assert.ok(lines.includes("I see you have brought me some hides. Would you like me to tan them for you?"), JSON.stringify(lines));
  assert.ok(!lines.includes("I see you have brought me a hide. Would you like me to tan it for you?"));
  assert.deepEqual(options, ["Yes please.", "No thanks."]);
  await choose(f, "Yes please.");
  assert.equal(f.player.getInterfaceId(), TANNING);
});

test("Ellis's Talk-to without hides keeps the standard conversation", async t => {
  const f = fixture(t, core.NpcIdentifiers.ELLIS, 3275, 3193);
  option(f, "Talk-to");
  const options = await talkToMenu(f);
  assert.ok(options.includes("Can I buy some leather then?"), JSON.stringify(options));
  assert.ok(!options.includes("Yes please."));
});

test("Chouani's Talk-to follows the player's hides", async t => {
  const f = fixture(t, core.NpcIdentifiers.CHOUANI, 1371, 3358), I = core.ItemIdentifiers;
  completeChildrenOfTheSun(f.player);
  option(f, "Talk-to");
  const lines = [];
  assert.equal(await talkToMenu(f, lines), null, "no hides: no offer");
  assert.ok(lines.includes("No thanks. I don't have any hides."), JSON.stringify(lines));
  f.player.getInventory().adds(I.COWHIDE, 1);
  option(f, "Talk-to");
  await choose(f, "Yes please.");
  assert.equal(f.player.getInterfaceId(), TANNING);
});

for (const [name, npcKey, x, y, z, answer] of [
  ["Sbott", "SBOTT", 3489, 3501, 0, "Yes please."],
  ["Tanner (Crafting Guild)", "TANNER", 2933, 3284, 1, "Yes please."],
  ["Leatherworker", "LEATHERWORKER", 2677, 3432, 0, "I'd like you to tan something for me."],
  ["Eodan", "EODAN", 1807, 9952, 0, "Can you tan some hides for me?"],
]) {
  test(`${name}'s Talk-to "${answer}" opens the tanning interface`, async t => {
    const f = fixture(t, core.NpcIdentifiers[npcKey], x, y, z), I = core.ItemIdentifiers;
    f.player.getInventory().adds(I.COINS, 10).adds(I.COWHIDE, 1);
    option(f, "Talk-to");
    await choose(f, answer);
    assert.equal(f.player.getInterfaceId(), TANNING);
  });
}

test("the Leatherworker only offers to tan when the player carries hides", async t => {
  const f = fixture(t, core.NpcIdentifiers.LEATHERWORKER, 2677, 3432);
  option(f, "Talk-to");
  const options = await talkToMenu(f);
  assert.ok(options.includes("What do you do here?"), JSON.stringify(options));
  assert.ok(!options.includes("I'd like you to tan something for me."));
});

test("a hide used on Ellis opens the interface; leather and other items get his lines", async t => {
  const f = fixture(t, core.NpcIdentifiers.ELLIS, 3275, 3193), I = core.ItemIdentifiers;
  const inventory = f.player.getInventory().adds(I.COWHIDE, 1).adds(I.LEATHER, 1).adds(I.COINS, 5);
  const use = itemId => {
    const slot = inventory.getSlotForItemId(itemId);
    PM.emitItemOnNpc({ player: f.player, target: f.npc, definition: f.npc.getCurrentDefinition(f.player), npcId: f.npcId,
      targetIndex: f.npc.getIndex(), item: inventory.getItems()[slot], itemId, slot, interfaceId: 149, handled: false });
  };
  use(I.COWHIDE);
  assert.equal(f.player.getInterfaceId(), TANNING);
  f.player.getPacketSender().sendInterfaceRemoval();
  for (const [itemId, line] of [[I.LEATHER, "Er... I have no use for that, I make the stuff!"], [I.COINS, "Er... Thanks, but no thanks!"]]) {
    use(itemId);
    const lines = [];
    await talkToMenu(f, lines);
    assert.deepEqual(lines, [line]);
  }
});
