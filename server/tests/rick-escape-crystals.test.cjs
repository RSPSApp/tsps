// Run after `yarn build`: node --test tests/rick-escape-crystals.test.cjs
//
// Rick (Wizards' Tower) sells escape crystals through the real Talk-to transcript: the generated
// data's condition/action steps had no owner, so choosing "Yes" took no coins and gave no crystal.
// The generated transcript still shows the old 75,000 wording; the purchase uses the current cache
// value, and osrsreboxed-db needs regenerating from the Wiki to correct that text (dumper follow-up).
// The price-wording assertions below therefore accept any amount and do not encode the stale text.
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

let core, nextIndex = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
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
  player.setLocation(new core.Location(3108, 3164, 1));
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    player.closeInterruptibleInterfaces();
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection };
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

async function talk(f) {
  // The world spawn is the transform parent 5931; the interaction uses the resolved form, as
  // NpcInteractionManager does (11409 for a player without the 2020 Halloween event).
  const npc = core.NPC.create(5931, new core.Location(3108, 3164, 1));
  const npcId = npc.getContentId(f.player);
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  return readLines(f);
}

async function answerAmount(f, amount) {
  await f.connection.dispatch([{ type: "dialogue_amount", amount }]);
  f.connection.processTurnPackets();
}

const COINS = () => core.ItemIdentifiers.COINS;
const CRYSTAL = () => core.CacheDefinitions.getObjId("tob_teleport");
const PRICE = 10_000;
const OPEN_BUY = "Can I buy an Escape crystal?";
const OPEN_BUY_F2P = "Can I buy an Members object?";
const PLACES = "Which places can the Escape crystal teleport me out of?";
const PLACES_F2P = "Which places can the Members object teleport me out of?";

function withWorld(t, members) {
  const original = core.WorldDefinition.isMembersWorld;
  core.WorldDefinition.isMembersWorld = () => members;
  t.after(() => { core.WorldDefinition.isMembersWorld = original; });
}

test("the members menu offers only the escape-crystal route, at its 242 price", async (t) => {
  withWorld(t, true);
  const f = fixture(t);
  f.player.getInventory().setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  assert.deepEqual(options(f), ["Who are you?", OPEN_BUY, PLACES, "What are you doing here?", "Goodbye."]);

  await choose(f, OPEN_BUY);
  const lines = await readLines(f);
  assert.ok(lines.includes("Can I buy an Escape crystal?"), JSON.stringify(lines));
  assert.ok(lines.includes("Yes! Of course."), JSON.stringify(lines));
  assert.match(prompt(f), /^Buy an escape crystal for [\d,]+ coins\?$/, "the generated transcript supplies the prompt wording");
  assert.deepEqual(options(f), ["Yes", "No"]);
});

test("Yes takes 10,000 coins and gives one crystal", async (t) => {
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

test("the amount buys what the coins afford: 20,000 coins and 3 asked buys 2", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), 20_000));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  await answerAmount(f, 3);
  assert.equal(inventory.getAmount(COINS()), 0);
  assert.equal(inventory.getAmount(CRYSTAL()), 2);
});

test("9,999 coins gets the Wiki refusal, no prompt and no sale", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE - 1));
  await talk(f);
  await choose(f, OPEN_BUY);
  const lines = await readLines(f);
  assert.ok(lines.some((line) => /^It looks like you can't afford any crystals\. They cost [\d,]+ coins each\.$/.test(line)),
    JSON.stringify(lines));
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
  assert.ok(lines.some((line) => /^So, would you like to buy one\? They cost [\d,]+ gold each!$/.test(line)), JSON.stringify(lines));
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
  inventory.setItem(0, new core.Item(COINS(), 20_000));
  for (let slot = 1; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.COWHIDE, 1));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  assert.ok(f.player.getEnteredAmountAction(), "the amount prompt opens");
  await answerAmount(f, 1);
  assert.equal(inventory.getAmount(COINS()), 20_000);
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

test("a stale amount answer after the conversation was replaced takes nothing", async (t) => {
  withWorld(t, true);
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(COINS(), PRICE));
  await talk(f);
  await choose(f, OPEN_BUY);
  await readLines(f);
  await choose(f, "Yes");
  const action = f.player.getEnteredAmountAction();
  assert.ok(action);
  f.player.getDialogueManager().reset();
  action.execute(1);
  assert.equal(inventory.getAmount(COINS()), PRICE);
  assert.equal(inventory.getAmount(CRYSTAL()), 0);
});
