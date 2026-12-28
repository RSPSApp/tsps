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
const SKULLY = 10382, COINS = 995, RUNE_PLATEBODY = 1127;
const CLAIMED = "How much loot have I claimed?";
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
  assert.deepEqual(options(f), ["How does the chest work?", "Can I have access to the chest?", "How much loot have I claimed?", "Who are you, exactly?", "Goodbye."]);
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

/** Puts a key with `amount` rune platebodies in the pack; returns its slot. */
function key(f, amount) {
  const inventory = f.player.getInventory();
  inventory.add(Keys.createKey([new core.Item(RUNE_PLATEBODY, amount)]), false);
  return inventory.getItems().findIndex((item) => Keys.isLootKey(item));
}
const gp = (amount) => (amount * core.ItemDefinition.forId(RUNE_PLATEBODY).getGrandExchangeValue()).toLocaleString("en-US") + "gp";
async function claimed(f) {
  await talk(f);
  return (await choose(f, CLAIMED)).flat().join(" ").replace(/\s+/g, " ");
}

test("Skully tells how much loot was claimed and destroyed, in each of his answers", async (t) => {
  const f = fixture(t, { mode: null, unlocked: true });
  assert.match(await claimed(f), /you haven't claimed a key yet, I reckon you've claimed a total of 0gp worth of loot\./);

  assert.ok(Keys.openKey(f.player, key(f, 4)), "control: the key opened");
  assert.ok((await claimed(f)).includes(`You've claimed 1 key, containing loot worth about ${gp(4)}. I haven't seen you destroy anything of value yet, though.`));
  Keys.destroyChestItem(f.player, 0, 1);
  assert.ok((await claimed(f)).includes(`You've claimed 1 key, containing loot worth about ${gp(4)}. You've destroyed ${gp(1)} worth of it.`));
  // The chest's "destroy all" button, confirmed.
  f.player.setInterfaceId(742);
  assert.ok(Keys._test.handleInterfaceAction(f.player, { buttonId: (742 << 16) | 43, action: 1 }));
  assert.ok((await claimed(f)).includes(`You've claimed 1 key, containing loot worth about ${gp(4)}, and you destroyed everything of value.`));

  assert.ok(Keys.openKey(f.player, key(f, 2)));
  assert.ok((await claimed(f)).includes(`You've claimed 2 keys, containing loot worth about ${gp(6)}. You've destroyed ${gp(4)} worth of it.`));
  assert.ok(Keys.takeChestItem(f.player, 0, "inventory"));
  assert.ok((await claimed(f)).includes(`You've destroyed ${gp(4)} worth of it.`), "taking loot is not destroying it");
});

test("a key's own Destroy counts as claimed and destroyed; one that is only lost counts as neither", async (t) => {
  const f = fixture(t, { mode: "ironman", unlocked: true });
  f.player.getInventory().deleteAtSlot(key(f, 1), 1);
  assert.match(await claimed(f), /haven't claimed a key yet/);
  assert.ok(options(f).includes("Goodbye."), "an Ironman is back at his menu");

  for (const amount of [1, 1]) {
    const slot = key(f, amount);
    const event = { player: f.player, item: f.player.getInventory().getItems()[slot], itemId: f.player.getInventory().getItems()[slot].getId(), slot, clickType: 5, option: "Destroy", handled: false };
    f.player.moveTo(new core.Location(3100, 3560));
    PM.emitItemAction(event);
    await choose(f, "Destroy");
    f.player.moveTo(new core.Location(3138, 3626));
  }
  assert.ok((await claimed(f)).includes(`You've claimed 2 keys, containing loot worth about ${gp(2)}, and you destroyed everything of value.`));
});

test("a key's Destroy: any key in safety, on dangerous ground only one under 1,000,000", async (t) => {
  const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
  const zone = (tag, ...box) => {
    const boundary = new core.Boundary(...box, 0), zones = WORLD_ZONE_BOUNDARIES[tag];
    zones.push(boundary);
    t.after(() => zones.splice(zones.indexOf(boundary), 1));
  };
  const f = fixture(t, { mode: null, unlocked: true }), inventory = f.player.getInventory(), said = [];
  const send = f.player.sendMessage.bind(f.player);
  f.player.sendMessage = (text) => { said.push(text); return send(text); };
  const price = (id) => core.ItemDefinition.forId(id)?.getGrandExchangeValue() ?? 0;
  const even = Array.from({ length: 3000 }, (_, id) => id).find((id) => price(id) > 1 && 1_000_000 % price(id) === 0);
  /** Destroys a key worth `value` at (x, y): true once it is gone, false when it is refused. */
  const destroys = async (value, [x, y]) => {
    const made = Keys.createKey([new core.Item(even, Math.ceil(value / price(even)))]);
    if (value === 1_000_000) assert.equal(Keys.describeKey(made).value, value, "control: exactly the limit");
    inventory.resetItems();
    inventory.add(made, false);
    const slot = inventory.getItems().findIndex((item) => Keys.isLootKey(item)), item = inventory.getItems()[slot];
    f.player.moveTo(new core.Location(x, y));
    said.length = 0;
    PM.emitItemAction({ player: f.player, item, itemId: item.getId(), slot, clickType: 5, option: "Destroy", handled: false });
    if (!options(f).length) {
      assert.deepEqual(said, ["The loot is worth too much for you to destroy it here. Go somewhere safe first."]);
      assert.equal(Keys.countKeys(f.player), 1);
      return false;
    }
    await choose(f, "Destroy");
    assert.equal(Keys.countKeys(f.player), 0);
    return true;
  };
  const under = 1_000_000 - price(even), over = 1_000_000 + price(even);
  const each = async (at) => [await destroys(under, at), await destroys(1_000_000, at), await destroys(over, at)];
  const LUMBRIDGE = [3222, 3218];
  const crater = require("../plugins/minigames/bountyhunter/State.BountyHunter").CRATER.arena;
  assert.deepEqual(await each(LUMBRIDGE), [true, true, true], "Lumbridge");
  assert.deepEqual(await each([3100, 3560]), [true, false, false], "the Wilderness");
  assert.deepEqual(await each([3138, 3626]), [true, false, false], "Ferox Enclave");
  assert.deepEqual(await each([crater.minX + 10, crater.minY + 10]), [true, false, false], "Bounty Hunter's crater");

  zone("pvp", 0, 0x3fff, 0, 0x3fff);
  assert.deepEqual(await each(LUMBRIDGE), [true, false, false], "a PvP world");
  zone("safe", 3215, 3230, 3210, 3225);
  assert.deepEqual(await each(LUMBRIDGE), [true, true, true], "a PvP world's safe zone");

  // A walk already going when the question opens carries on under it, here out of the safe zone (x 3230 is its edge).
  const answersAfterWalking = async (value) => {
    inventory.resetItems();
    inventory.add(Keys.createKey([new core.Item(even, Math.ceil(value / price(even)))]), false);
    const slot = inventory.getItems().findIndex((item) => Keys.isLootKey(item)), item = inventory.getItems()[slot];
    f.player.moveTo(new core.Location(3228, 3218));
    f.player.setNeedsPlacement(false);
    const walk = f.player.getMovementQueue();
    walk.addSteps(new core.Location(3233, 3218));
    PM.emitItemAction({ player: f.player, item, itemId: item.getId(), slot, clickType: 5, option: "Destroy", handled: false });
    assert.ok(options(f).includes("Destroy"), "asked in safety");
    for (let i = 0; i < 8; i++) walk.process();
    assert.equal(f.player.getLocation().getX(), 3233, "control: walked out");
    said.length = 0;
    await choose(f, "Destroy");
    return [Keys.countKeys(f.player), said.slice()];
  };
  assert.deepEqual(await answersAfterWalking(over), [1, ["The loot is worth too much for you to destroy it here. Go somewhere safe first."]]);
  assert.deepEqual(await answersAfterWalking(under), [0, []], "a key under the limit is destroyed there");
});
