// Run after `yarn build`: node --test tests/skully-ironman-talk.test.cjs
// Skully's Talk-to gives an Ironman his Ironman transcript (Wiki, Transcript:Skully#Ironman dialogue), and its
// "Yes, pay 1 million coins!" really sells the loot keys. Real plugins, dialogue and continue packets; no client ran.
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
const SKULLY = 10382, COINS = 995;
let core, Keys, nextIndex = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Keys = require("../plugins/items/LootKeys.plugin");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t, { mode = "ironman", coins = 0, unlocked = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername(`skully${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3138, 3626));
  if (mode) player.setAttribute("ironman:mode", mode);
  if (coins) player.getInventory().add(new core.Item(COINS, coins), false);
  if (unlocked) Keys.setLootKeysEnabled(player, true);
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = core.NPC.create(SKULLY, new core.Location(3139, 3626));
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, npc };
}

const coins = (f) => f.player.getInventory().getAmount(COINS);
const options = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 30 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}
async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
  return readLines(f);
}
async function talk(f) {
  PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: SKULLY, clickType: 1, option: "Talk-to", handled: false });
  return readLines(f);
}

test("an Ironman hears Skully's Ironman lines, and can come back to his menu", async (t) => {
  const f = fixture(t);
  assert.match((await talk(f)).join(" "), /They call me Skully/);
  assert.deepEqual(options(f), ["How does the chest work?", "Can I have access to the chest?", "Who are you, exactly?", "Goodbye."]);
  assert.match((await choose(f, "How does the chest work?")).join(" "), /I know you Iron people are weird about taking other people's stuff/);
  assert.ok(options(f).includes("Can I have access to the chest?"), "back at the menu");
  assert.match((await choose(f, "Goodbye.")).join(" "), /I'll be here if you need anything/);
});

test("paying takes 1,000,000 coins once and unlocks loot keys", async (t) => {
  const f = fixture(t, { coins: 1_500_000 });
  await talk(f);
  await choose(f, "Can I have access to the chest?");
  await choose(f, "Sure, I'll pay for that.");
  assert.equal(coins(f), 1_500_000, "nothing taken before the last yes");
  assert.match((await choose(f, "Yes, pay 1 million coins!")).join(" "), /You'll now get loot keys/);
  assert.equal(coins(f), 500_000);
  assert.equal(Keys.hasEnabledLootKeys(f.player), true);

  await talk(f);
  assert.ok(!options(f).includes("Can I have access to the chest?"), "not sold twice");
  await choose(f, "Can I change how these loot keys work?");
  assert.ok(options(f).includes("Disable Loot Keys"), "his settings");
  assert.equal(coins(f), 500_000);
});

test("without the coins he refuses, and nothing changes", async (t) => {
  const f = fixture(t, { coins: 999_999 });
  await talk(f);
  await choose(f, "Can I have access to the chest?");
  await choose(f, "Sure, I'll pay for that.");
  assert.match((await choose(f, "Yes, pay 1 million coins!")).join(" "), /I don't think you have enough money/);
  assert.equal(coins(f), 999_999);
  assert.equal(Keys.hasUnlockedLootKeys(f.player), false);
});

test("other accounts keep the settings menu, which still sells the keys", async (t) => {
  const f = fixture(t, { mode: null, coins: 1_000_000 });
  await talk(f);
  await choose(f, "Unlock Loot Keys (1,000,000 coins)");
  assert.equal(coins(f), 0);
  assert.equal(Keys.hasEnabledLootKeys(f.player), true);
});
