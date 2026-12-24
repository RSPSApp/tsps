// Run after `yarn build`: node --test tests/joint-saves-floor.test.cjs
// Players linked by an item that went through the floor or a shop's stock are stored together by the next save of
// either (docs/player-saves.md, "Players linked by an item"). Real plugins, Players, drops, takes, shop and SQLite
// backend: the messages counted are the writer's transactions.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-joint-floor-"));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(directory, "players.sqlite");
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = "0";
const h = require("./joint-save-routes.cjs");
let I, SaveLinks;

before(async () => {
  await h.setup();
  I = h.core.ItemIdentifiers;
  ({ SaveLinks } = require("../dist/game/entity/impl/player/persistence/SaveLinks"));
});
beforeEach(() => { h.core.World.getItems().length = 0; });
after(async () => {
  h.teardown();
  h.persistence.failedWrites.clear();
  await h.persistence.flush();
  h.persistence.database.close();
  await h.persistence.writer?.terminate();
  fs.rmSync(directory, { recursive: true, force: true });
});

const row = (player) => h.persistence.database.prepare("SELECT save_json AS json FROM player_saves WHERE username = ?").get(h.persistence.keyOf(player));
const stored = (player, id) => JSON.parse(row(player).json).inventory.reduce((sum, item) => sum + (item?.id === id ? item.amount : 0), 0);
const names = (...players) => players.map((player) => h.persistence.keyOf(player)).sort();

function writes(t) {
  const sent = [];
  const send = h.persistence.send;
  t.mock.method(h.persistence, "send", function (players) {
    sent.push(players.map(({ username }) => username).sort());
    return send.call(this, players);
  });
  return sent;
}

let made = 0;
async function people(...packs) {
  const players = packs.map((items) => h.player(`floor${made++}`, items));
  for (const player of players) h.persistence.save(player, "start");
  await h.persistence.flush();
  return players;
}
const save = async (player, reason = "autosave") => {
  h.persistence.save(player, reason);
  await h.persistence.flush();
};
const bones = () => [[I.DRAGON_BONES, 1]];

for (const [name, route] of Object.entries(h.throughFloor)) {
  for (const last of [true, false]) test(`${name}: no save of its own; the next save of the ${last ? "last" : "first"} stores them all`, async (t) => {
    const players = route.make();
    h.persistence.saveTogether(players, "start");
    await h.persistence.flush();
    const sent = writes(t);
    route.run(players);
    await h.persistence.flush();
    assert.deepEqual(sent, []);
    const leaver = players.at(last ? -1 : 0);
    leaver.onLogout();
    leaver.saveLast();
    await h.persistence.flush();
    assert.deepEqual(sent, [names(...players)]);
    assert.deepEqual(players.map((player) => route.worth(JSON.parse(row(player).json))), players.map((_, i) => i === players.length - 1 ? 1 : 0));
    const other = players.at(last ? 0 : -1);
    await save(other);
    assert.deepEqual(sent.slice(1), [names(other)], "then each is on their own again");
  });
}

test("a giver saved after the drop is left alone, and a spawn notes nobody", async (t) => {
  const [giver, taker] = await people(bones(), []);
  const stack = h.drop(giver, I.DRAGON_BONES);
  await save(giver);
  const sent = writes(t);
  h.take(taker, stack);
  await save(taker);
  assert.deepEqual(sent, [names(taker)]);
  const { ItemOnGround, ItemOnGroundManager, GroundItemState } = h.core;
  const spawn = ItemOnGroundManager.register(new ItemOnGround(GroundItemState.SEEN_BY_EVERYONE, undefined, giver.getLocation().clone(), new h.core.Item(I.BIG_BONES, 1), false, -1, null, true));
  assert.equal(spawn.givers, null);
  const bot = h.player("floorbot", bones());
  bot.setAttribute("bot-skip-persistence", true);
  assert.equal(h.drop(bot, I.DRAGON_BONES).givers, null);
});

test("a stack keeps its giver when part of it is taken, and when it joins another", async (t) => {
  const [giver, first, second] = await people([[I.COINS, 100]], [[I.COINS, 2147483647 - 40]], []);
  h.drop(giver, I.COINS);
  await save(giver);
  giver.getInventory().adds(I.COINS, 50);
  await save(giver);
  const stack = h.drop(giver, I.COINS);
  assert.equal(stack.getItem().getAmount(), 150, "one stack");
  const sent = writes(t);
  assert.equal(h.take(first, stack), 40);
  assert.equal(h.take(second, stack), 110);
  await save(second);
  assert.deepEqual(sent, [names(giver, first, second)]);
});

test("a shop's stock keeps its sellers while it lasts", async (t) => {
  const [one, two, buyer] = await people([[I.RUNE_PLATEBODY, 1]], [[I.RUNE_PLATEBODY, 1]], [[I.COINS, 1_000_000]]);
  const { shop, sell, buy } = h.shop();
  for (const seller of [one, two]) sell(seller, I.RUNE_PLATEBODY);
  await save(one);
  const sent = writes(t);
  buy(buyer, I.RUNE_PLATEBODY);
  await save(buyer);
  assert.deepEqual(sent, [names(two, buyer)]);
  buy(buyer, I.RUNE_PLATEBODY);
  assert.equal(shop.givers.has(I.RUNE_PLATEBODY), false);
});

test("an item that went through a bot still links the players", async (t) => {
  const [giver, taker] = await people(bones(), []);
  const bot = h.player("floorbot");
  bot.setAttribute("bot-skip-persistence", true);
  h.take(bot, h.drop(giver, I.DRAGON_BONES));
  h.take(taker, h.drop(bot, I.DRAGON_BONES));
  const sent = writes(t);
  await save(taker);
  assert.deepEqual(sent, [names(giver, taker)]);

  const { Trading } = require("../dist/game/content/Trading");
  const [other, trader] = await people(bones(), []);
  h.take(bot, h.drop(other, I.DRAGON_BONES));
  sent.length = 0;
  Trading.saveBoth(bot, trader);
  await h.persistence.flush();
  assert.deepEqual(sent, [names(other, trader)], "a trade with the bot too");
});

test("into an open Looting bag is a take too", async (t) => {
  const [giver, taker] = await people(bones(), [[I.LOOTING_BAG_2, 1]]);
  const stack = h.drop(giver, I.DRAGON_BONES);
  h.PM.emitGroundItemPickup({ player: taker, groundItem: stack, groundItemId: I.DRAGON_BONES, clickType: 1, location: { x: 3100, y: 3600, z: 0 }, handled: false });
  assert.equal(stack.isPendingRemoval(), true);
  assert.equal(taker.getInventory().getAmount(I.DRAGON_BONES), 0);
  const sent = writes(t);
  await save(taker);
  assert.deepEqual(sent, [names(giver, taker)]);
});

test("more linked players than the limit are saved at once, in one write", async (t) => {
  const { LIMIT } = SaveLinks;
  const players = await people(...Array.from({ length: LIMIT + 1 }, bones));
  const sent = writes(t);
  for (let i = 0; i < LIMIT; i++) h.take(players[i + 1], h.drop(players[i], I.DRAGON_BONES));
  assert.deepEqual(sent, []);
  await h.persistence.flush();
  assert.deepEqual(sent, [names(...players)]);
  assert.equal(h.persistence.links.groupOf(players[0]), undefined);
});

test("a stack with more givers than the limit saves the first of them", async (t) => {
  const { LIMIT } = SaveLinks;
  const sellers = await people(...Array.from({ length: LIMIT + 2 }, () => [[I.RUNE_PLATEBODY, 1]]));
  const { shop, sell } = h.shop();
  shop.stock.delete(I.RUNE_PLATEBODY);
  shop.givers.delete(I.RUNE_PLATEBODY);
  const sent = writes(t);
  for (const seller of sellers) sell(seller, I.RUNE_PLATEBODY);
  await h.persistence.flush();
  assert.deepEqual(sent, [names(sellers[0]), names(sellers[1])]);
  assert.equal(shop.givers.get(I.RUNE_PLATEBODY).length, LIMIT);
});

test("a valuable take is stored at once, with the giver; a cheap one isn't", async (t) => {
  const [giver, taker] = await people([[I.COINS, 10_000_000]], []);
  h.core.ItemOnGroundManager.registerGlobal(giver, new h.core.Item(I.COINS, 10_000_000));
  const [stack] = h.floor(I.COINS);
  giver.getInventory().resetItems();
  const sent = writes(t);
  h.take(taker, stack);
  await h.persistence.flush();
  assert.deepEqual(sent, [names(giver, taker)]);
  const loot = h.core.ItemOnGroundManager.registers(taker, new h.core.Item(I.COINS, 9_999_999));
  h.take(taker, loot);
  await h.persistence.flush();
  assert.equal(sent.length, 1);
});

test("every way the floor manager registers a stack for a player notes them, and what a full inventory gives back too", async () => {
  const [player] = await people(Array.from({ length: 28 }, () => [I.DRAGON_BONES, 1]));
  const { ItemOnGroundManager: floor, Item, Location } = h.core;
  const at = new Location(3105, 3605, 0);
  for (const [id, put] of [
    [I.LOGS, (item) => floor.registers(player, item)],
    [I.OAK_LOGS, (item) => floor.registerLocation(player, item, at, null, { goesGlobal: false })],
    [I.WILLOW_LOGS, (item) => floor.registerNonGlobal(player, item)],
    [I.MAPLE_LOGS, (item) => floor.registerNonGlobals(player, item, at)],
    [I.YEW_LOGS, (item) => floor.registerGlobal(player, item)],
    [I.MAGIC_LOGS, (item) => player.getInventory().forceAdd(player, item)],
  ]) {
    put(new Item(id, 1));
    assert.deepEqual(h.floor(id)[0].givers?.map((giver) => giver.player), [player]);
  }
});

test("a quest item dropped for another player to take notes who dropped it", async () => {
  const [giver, taker] = await people([[I.PHOENIX_CROSSBOW, 1]], []);
  h.useOn(giver, taker, I.PHOENIX_CROSSBOW);
  assert.equal(h.core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: giver, buttonId: h.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1, action: 1,
  }), true);
  const [stack] = h.floor(I.PHOENIX_CROSSBOW);
  assert.equal(stack.givers.some((each) => each.player === giver), true);
});

for (const failed of [false, true]) test(`a player who logs in again ${failed ? "after a failed" : "during a pending"} last save is stored once, in the present state`, async (t) => {
  t.mock.method(console, "error", () => {});
  const [giver, taker] = await people([[I.DRAGON_BONES, 1], [I.BIG_BONES, 1]], []);
  const name = giver.getUsername(), key = h.persistence.keyOf(giver);
  const first = h.drop(giver, I.DRAGON_BONES);
  if (failed) h.persistence.database.exec(`CREATE TRIGGER failing BEFORE UPDATE ON player_saves WHEN NEW.username = '${key}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  giver.saveLast();
  if (failed) {
    await assert.rejects(h.persistence.flush());
    h.persistence.database.exec("DROP TRIGGER failing");
  }
  h.take(taker, first);
  const again = h.player(name, [[I.BIG_BONES, 1]]); // As the last save has them.
  h.take(taker, h.drop(again, I.BIG_BONES));
  const group = h.persistence.links.groupOf(taker);
  assert.deepEqual([giver, taker, again].map((player) => group.has(player)), [true, true, true]);
  const sent = writes(t);
  await save(taker);
  assert.deepEqual(sent, [names(giver, taker)]);
  const has = (player) => [stored(player, I.DRAGON_BONES), stored(player, I.BIG_BONES)];
  assert.deepEqual([has(again), has(taker)], [[0, 0], [1, 1]]);
  await save(again);
  assert.deepEqual(sent.slice(1), [names(again)]);
});

test("a note stays until the state it belongs to is stored, not an earlier one", async (t) => {
  t.mock.method(console, "error", () => {});
  const [giver] = await people([[I.DRAGON_BONES, 1], [I.BIG_BONES, 1]]);
  const first = h.drop(giver, I.DRAGON_BONES);
  h.persistence.database.exec(`CREATE TRIGGER failing BEFORE UPDATE ON player_saves WHEN NEW.username = '${h.persistence.keyOf(giver)}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  h.persistence.save(giver, "autosave");
  await assert.rejects(h.persistence.flush());
  h.persistence.database.exec("DROP TRIGGER failing");
  const second = h.drop(giver, I.BIG_BONES);
  giver.getInventory().getItems()[5] = new h.core.Item(I.COINS, NaN);
  h.persistence.save(giver, "autosave");
  await assert.rejects(h.persistence.flush());
  h.persistence.retryUnstored();
  await h.persistence.flush().catch(() => {});
  assert.equal(stored(giver, I.DRAGON_BONES), 0);
  assert.deepEqual([first, second].map((stack) => stack.givers[0].player), [null, giver]);
  h.persistence.failedWrites.clear();
});

for (const [when, refuse] of [
  ["as it is checked", (player) => { player.getInventory().getItems()[5] = new h.core.Item(I.COINS, NaN); }],
  ["as it is made", (player) => { player.getInventory = () => { throw new Error("broken"); }; }],
]) test(`a linked player whose save is refused ${when} is handled on its own`, async (t) => {
  t.mock.method(console, "error", () => {});
  const [giver, taker, third] = await people(bones(), bones(), []);
  h.take(third, h.drop(taker, I.DRAGON_BONES));
  h.take(taker, h.drop(giver, I.DRAGON_BONES));
  refuse(giver);
  h.persistence.save(taker, "autosave");
  await assert.rejects(h.persistence.flush());
  await h.persistence.flush(taker);
  assert.deepEqual([stored(taker, I.DRAGON_BONES), stored(third, I.DRAGON_BONES)], [1, 1]);
  assert.equal(h.persistence.failedWrites.has(h.persistence.keyOf(giver)), true, "for the recovery file");
  assert.equal(h.persistence.failedWrites.has(h.persistence.keyOf(taker)), false);
  const sent = writes(t);
  await h.persistence.save(third, "autosave");
  assert.deepEqual(sent, [names(third)], "and nobody waits for them");
  h.persistence.failedWrites.clear();
});

test("a refused save ends the player's links", async (t) => {
  t.mock.method(console, "error", () => {});
  const [giver, taker] = await people(bones(), []);
  h.take(taker, h.drop(giver, I.DRAGON_BONES));
  giver.getInventory = () => { throw new Error("broken"); };
  assert.throws(() => h.persistence.save(giver, "logout"), /broken/);
  const sent = writes(t);
  h.persistence.save(taker, "autosave");
  assert.deepEqual(sent, [names(taker)]);
  await h.persistence.flush(taker);
  h.persistence.failedWrites.clear();
});

test("a giver whose save the disk failed is still stored with the taker, online or gone", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const gone of [false, true]) {
    const [giver, taker] = await people(bones(), []);
    const stack = h.drop(giver, I.DRAGON_BONES);
    const name = h.persistence.keyOf(giver);
    h.persistence.database.exec(`CREATE TRIGGER failing BEFORE UPDATE ON player_saves WHEN NEW.username = '${name}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    if (gone) giver.saveLast();
    else h.persistence.save(giver, "autosave");
    await assert.rejects(h.persistence.flush());
    h.take(taker, stack);
    h.persistence.database.exec("DROP TRIGGER failing");
    const sent = writes(t);
    await save(taker);
    assert.deepEqual(sent, [names(giver, taker)]);
    assert.deepEqual([stored(giver, I.DRAGON_BONES), stored(taker, I.DRAGON_BONES)], [0, 1]);
    t.mock.restoreAll();
    t.mock.method(console, "error", () => {});
  }
});

test("a shutdown stores linked players together; called off, what changed hands meanwhile is too", async (t) => {
  const [giver, taker, other] = await people(bones(), [], []);
  h.take(taker, h.drop(giver, I.DRAGON_BONES));
  const sent = writes(t);
  for (const player of [giver, taker, other]) {
    h.persistence.cancelRequestedSave(player);
    h.persistence.save(player, "shutdown");
  }
  h.persistence.holdSaves();
  await h.persistence.flush();
  assert.deepEqual(sent[0], names(giver, taker));
  sent.length = 0;
  h.persistence.requestSaveTogether([giver, other], "bond-transfer");
  h.persistence.saveTogether([other, taker], "trade");
  assert.deepEqual(sent, []);
  h.persistence.resumeSaves();
  await h.persistence.flush();
  assert.deepEqual(sent, [names(giver, taker, other)]);
});

test("a stack that is moved keeps its giver, and the JSON backend stores the two together as well", async (t) => {
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const { GameConstants } = h.core;
  const folder = JsonPlayerPersistence.SAVE_DIRECTORY;
  JsonPlayerPersistence.SAVE_DIRECTORY = path.join(directory, "characters");
  const json = new JsonPlayerPersistence();
  GameConstants.PLAYER_PERSISTENCE = json;
  t.after(() => { GameConstants.PLAYER_PERSISTENCE = h.persistence; JsonPlayerPersistence.SAVE_DIRECTORY = folder; });
  const [giver, taker] = [h.player("jsongiver", bones()), h.player("jsontaker")];
  const stack = h.drop(giver, I.DRAGON_BONES);
  const moved = h.core.ItemOnGroundManager.relocate(stack, new h.core.Location(3101, 3600, 0)) ?? h.floor(I.DRAGON_BONES).at(-1);
  h.take(taker, moved);
  json.save(taker, "autosave");
  await json.flush();
  const held = (name) => json.load(name).getInventory().filter((item) => item?.getId() === I.DRAGON_BONES).length;
  assert.deepEqual([held("jsongiver"), held("jsontaker")], [0, 1]);
  assert.equal(json.links.groupOf(giver), undefined);
});
