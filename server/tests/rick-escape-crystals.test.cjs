// Run after `yarn build`: node --test tests/rick-escape-crystals.test.cjs
//
// Rick (Wizards' Tower) sells escape crystals through the real Talk-to transcript: the generated
// data's condition/action steps had no owner, so choosing "Yes" took no coins and gave no crystal.
// Rick's price matches the generated transcript until the updated dialogue is imported.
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
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin.js");

let core, codec, nextIndex = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
});
after(() => PM.emitServerShutdown({}));

function fixture(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`rick${nextIndex}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3109, 3164, 1));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = core.NPC.create(5931, new core.Location(3108, 3164, 1));
  assert.ok(core.World.getNpcs().add(npc));
  npc.setRegistered(true);
  npc.needsPlacement = false;
  t.after(() => {
    player.closeInterruptibleInterfaces();
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getNpcs().remove(npc);
    npc.setRegistered(false);
  });
  return { player, connection, npc };
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

const options = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
const prompt = (f) => core.MultiChatboxPrompt.getPending(f.player)?.title;

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
}

/** Continues until the next menu or the end, returning the lines shown. */
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 20 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}

async function clickNpc(f, action) {
  const clickType = f.npc.getCurrentDefinition(f.player).getActions().indexOf(action) + 1;
  assert.ok(clickType > 0, `Rick offers ${action}`);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  return readLines(f);
}

function talk(f) {
  return clickNpc(f, "Talk-to");
}

async function answerAmount(f, amount) {
  await f.connection.dispatch([{ type: "dialogue_amount", amount }]);
  f.connection.processTurnPackets();
}

const COINS = () => core.ItemIdentifiers.COINS;
const CRYSTAL = () => core.CacheDefinitions.getObjId("tob_teleport");
const PRICE = 75_000;
const UNLOCK_VARBIT = 13673;
const MEMBERS_NOTICE = 805;
const OPEN_BUY = "Can I buy an Escape crystal?";
const OPEN_BUY_F2P = "Can I buy an Members object?";
const PLACES = "Which places can the Escape crystal teleport me out of?";
const PLACES_F2P = "Which places can the Members object teleport me out of?";

function withWorld(t, members) {
  const original = core.WorldDefinition.isMembersWorld;
  core.WorldDefinition.isMembersWorld = () => members;
  t.after(() => { core.WorldDefinition.isMembersWorld = original; });
}

test("the members menu offers only the escape-crystal route, at the transcript price", async (t) => {
  withWorld(t, true);
  const f = fixture(t);
  f.player.getInventory().setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  assert.deepEqual(options(f), ["Who are you?", OPEN_BUY, PLACES, "What are you doing here?", "Goodbye."]);

  await choose(f, OPEN_BUY);
  const lines = await readLines(f);
  assert.ok(lines.includes("Can I buy an Escape crystal?"), JSON.stringify(lines));
  assert.ok(lines.includes("Yes! Of course."), JSON.stringify(lines));
  assert.equal(prompt(f), `Buy an escape crystal for ${PRICE} coins?`);
  assert.deepEqual(options(f), ["Yes", "No"]);
  assert.equal(f.player.getPacketSender().getVarbit(UNLOCK_VARBIT), 0);
});

test("Yes takes 75,000 coins and gives one crystal", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction(), "the amount prompt opens");
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), 0);
  assert.equal(inventory.getAmount(CRYSTAL()), 1);
  assert.equal(f.player.getEnteredAmountAction(), null);
});

test("the amount buys what the coins afford: 150,000 coins and 3 asked buys 2", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), 2 * PRICE));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  await answerAmount(f, 3);
  assert.equal(inventory.getAmount(COINS()), 0);
  assert.equal(inventory.getAmount(CRYSTAL()), 2);
});

test("74,999 coins gets Rick's refusal, no prompt and no sale", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE - 1));
  await talk(f);
  await choose(f, OPEN_BUY);
  const lines = await readLines(f);
  assert.ok(lines.includes(`It looks like you can't afford any crystals. They cost ${PRICE} coins each.`), JSON.stringify(lines));
  assert.equal(f.player.getEnteredAmountAction(), null);
  assert.equal(inventory.getAmount(COINS()), PRICE - 1);
  assert.equal(inventory.getAmount(CRYSTAL()), 0);
});

test("the 'Which places' route buys through the same amount prompt", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  await choose(f, PLACES);
  const lines = await readLines(f);
  assert.ok(lines.includes(`So, would you like to buy one? They cost ${PRICE} gold each!`), JSON.stringify(lines));
  await choose(f, "Sure - I'd like to buy a crystal.");
  await readLines(f);
  assert.ok(f.player.getEnteredAmountAction(), "the amount prompt opens");
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), 0);
  assert.equal(inventory.getAmount(CRYSTAL()), 1);
});

test("a full inventory is refused when buying leaves coins in the stack", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), 2 * PRICE));
  for (let slot = 1; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.COWHIDE, 1));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction(), "the amount prompt opens");
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), 2 * PRICE);
  assert.equal(inventory.getAmount(CRYSTAL()), 0);
});

test("a full inventory can buy when the coins pay for all of it, freeing the coin slot", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  for (let slot = 1; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.COWHIDE, 1));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction(), "the amount prompt opens");
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), 0);
  assert.equal(inventory.getAmount(CRYSTAL()), 1);
});

test("a full inventory already holding a crystal stack can buy more", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  inventory.setItem(1, new core.Item(CRYSTAL(), 1));
  for (let slot = 2; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.COWHIDE, 1));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction(), "the amount prompt opens");
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), 0);
  assert.equal(inventory.getAmount(CRYSTAL()), 2);
});

test("answering zero closes without taking coins", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction(), "the amount prompt opens");
  await answerAmount(f, 0);
  assert.equal(inventory.getAmount(COINS()), PRICE);
  assert.equal(inventory.getAmount(CRYSTAL()), 0);
});

test("free-to-play shows only the Members object routes and refuses both without a sale", async (t) => {
  withWorld(t, false);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  assert.deepEqual(options(f), ["Who are you?", OPEN_BUY_F2P, PLACES_F2P, "What are you doing here?", "Goodbye."]);

  await choose(f, OPEN_BUY_F2P);
  let lines = await readLines(f);
  assert.ok(lines.includes("The crystals I'm selling are quite delicate. I'd feel more comfortable selling them on a members' world."),
    JSON.stringify(lines));
  assert.equal(f.player.getEnteredAmountAction(), null);
  assert.equal(f.player.getInterfaceId(), MEMBERS_NOTICE);
  assert.equal(inventory.getAmount(COINS()), PRICE);
  assert.equal(inventory.getAmount(CRYSTAL()), 0);

  const g = fixture(t);
  g.player.getInventory().setItem(0, new core.Item(COINS(), PRICE));
  await talk(g);
  await choose(g, PLACES_F2P);
  lines = await readLines(g);
  await choose(g, "Sure - I'd like to buy a crystal.");
  await readLines(g);
  assert.equal(g.player.getEnteredAmountAction(), null);
  assert.equal(g.player.getInterfaceId(), MEMBERS_NOTICE);
  assert.equal(g.player.getInventory().getAmount(COINS()), PRICE);
  assert.equal(g.player.getInventory().getAmount(CRYSTAL()), 0);
});

test("on free-to-play the 'anything to sell' branch calls it a Members object", async (t) => {
  withWorld(t, false);
  const f = fixture(t);
  await talk(f);
  await choose(f, "What are you doing here?");
  await readLines(f);
  await choose(f, "Do you have anything to sell?");
  const lines = await readLines(f);
  assert.ok(lines.some((line) => /I call them Members objects\.$/.test(line)), JSON.stringify(lines));
});

test("on members the same branch calls it an Escape crystal", async (t) => {
  withWorld(t, true);
  const f = fixture(t);
  await talk(f);
  await choose(f, "What are you doing here?");
  await readLines(f);
  await choose(f, "Do you have anything to sell?");
  const lines = await readLines(f);
  assert.ok(lines.some((line) => /I call them Escape crystals\.$/.test(line)), JSON.stringify(lines));
});

test("closing the amount prompt rejects a late answer", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction());
  await f.connection.dispatch([{ type: "interface_close" }]);
  f.connection.processTurnPackets();
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), PRICE);
  assert.equal(inventory.getAmount(CRYSTAL()), 0);
});

test("a forced relocation invalidates the amount even if the player returns to Rick", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction());
  const originalTile = f.player.getLocation().clone();
  f.player.moveTo(new core.Location(3222, 3218));
  f.player.moveTo(originalTile);
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), PRICE);
  assert.equal(inventory.getAmount(CRYSTAL()), 0);
});

test("a crystal stack near the cap is charged only for the crystals delivered", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), 2 * PRICE));
  inventory.setItem(1, new core.Item(CRYSTAL(), 2_147_483_646));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  await answerAmount(f, 2);
  assert.equal(inventory.getAmount(COINS()), PRICE);
  assert.equal(inventory.getAmount(CRYSTAL()), 2_147_483_647);
});

test("opening the amount prompt unlocks the real Buy-crystals option after save and relog", async (t) => {
  withWorld(t, true);
  const f = fixture(t);
  f.player.getInventory().setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.equal(f.player.getPacketSender().getVarbit(UNLOCK_VARBIT), 1);
  await answerAmount(f, 0);
  const saved = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const g = fixture(t);
  codec.hydratePlayerSave(JSON.parse(saved, codec.reviver.bind(codec))).applyToPlayer(g.player);
  g.player.setLocation(new core.Location(3109, 3164, 1));
  assert.equal(g.npc.getContentId(g.player), 11409);
  PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  assert.equal(g.npc.getContentId(g.player), 11410);
  await clickNpc(g, "Buy-crystals");
  assert.ok(g.player.getEnteredAmountAction());
  await answerAmount(g, 1);
  assert.equal(g.player.getInventory().getAmount(COINS()), 0);
  assert.equal(g.player.getInventory().getAmount(CRYSTAL()), 1);
});

for (const nestedOption of ["Sure - I'd like to buy a crystal.", PLACES_F2P]) {
  test(`on free-to-play the sales pitch's "${nestedOption}" reaches the members notice`, async (t) => {
    withWorld(t, false);
    const f = fixture(t);
    f.player.getInventory().setItem(0, new core.Item(COINS(), PRICE));
    await talk(f);
    await choose(f, "What are you doing here?");
    await readLines(f);
    await choose(f, "Do you have anything to sell?");
    await readLines(f);
    await choose(f, nestedOption);
    const lines = await readLines(f);
    if (nestedOption === PLACES_F2P) {
      await choose(f, "Sure - I'd like to buy a crystal.");
      lines.push(...await readLines(f));
    }
    assert.ok(lines.some((line) => line?.includes("more comfortable selling them on a members' world.")));
    assert.equal(f.player.getInterfaceId(), MEMBERS_NOTICE);
    assert.equal(f.player.getEnteredAmountAction(), null);
    assert.equal(f.player.getInventory().getAmount(COINS()), PRICE);
    assert.equal(f.player.getInventory().getAmount(CRYSTAL()), 0);
  });
}
