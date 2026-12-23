process.env.DISABLE_PLAYER_BOTS = "1";
// Run after `yarn build`: node --test tests/item-on-item-slots.test.cjs
//
// One inventory item used on another, through real client messages with a real Player and every plugin loaded:
// - a use whose slots no longer hold the two items clicked is dropped, as an item on an object, an NPC or a player is;
// - a pair no content answers gets "Nothing interesting happens." once (rsprox 269 tick 7952, 543 tick 1056, 712 tick
//   2117, 2783 tick 172, 3342 tick 4024);
// - content that answers with a refusal does not get that line as well.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { S: DS2 } = require("../plugins/quests/Progress.DragonSlayerII");

const NOTHING = "Nothing interesting happens.";
const SPOT = [3093, 3492];
let core;
let I;
let next = 7800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...SPOT);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** One game cycle in World.process's order: the tasks, then the player's clicks and movement. */
function tick(f, n = 1) {
  for (let i = 0; i < n; i++) {
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    core.World.processCycle++;
  }
}

/** A player with `items` ([name, amount]) in the first slots. */
function actor(t, items, level = 99) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("useqa" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...SPOT, 0));
  player.needsPlacement = false;
  for (const name of ["CRAFTING", "FIREMAKING", "FLETCHING"])
    player.getSkillManager().setMaxLevels(core.Skill[name], level, false).setCurrentLevels(core.Skill[name], level, false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection, inv: player.getInventory(), messages: [] };
  const sender = player.getPacketSender();
  for (const [method, index] of [["sendMessage", 0], ["sendTypedMessage", 1]]) {
    const send = sender[method].bind(sender);
    sender[method] = (...args) => { f.messages.push(args[index]); return send(...args); };
  }
  items.forEach(([name, amount], slot) => f.inv.setItem(slot, new core.Item(I[name], amount)));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return f;
}

/** The client's message: the item it saw in one slot used on the item it saw in another. */
const use = (f, slot, item, target, targetItem) => f.connection.dispatch([{
  type: "inventory_use_on", slot, itemId: I[item], target: { kind: "inventory", slot: target, itemId: I[targetItem] },
}]);
const ids = (f, count) => f.inv.getItems().slice(0, count).map((item) => item.getId());

test("a gem that was cut before the click is handled is not used: no bolt tip menu, and the cutting goes on", async (t) => {
  const f = actor(t, [["CHISEL", 1], ["DIAMOND", 1], ["DIAMOND", 1], ["UNCUT_DIAMOND", 1]]);
  const cleared = t.mock.method(f.player, "clearPendingAction");
  await use(f, 0, "CHISEL", 1, "UNCUT_DIAMOND");
  tick(f);
  assert.equal(f.player.getCreationMenu() ?? null, null);
  assert.deepEqual([f.messages, cleared.mock.callCount()], [[], 0]);
  await use(f, 0, "CHISEL", 1, "DIAMOND");
  tick(f);
  assert.ok(f.player.getCreationMenu(), "the cut diamond itself still opens its menu");
});

test("a changed used item, and a slot that is empty by then, drop the click too", async (t) => {
  for (const [slot, item, target, other] of [[0, "CHISEL", 1, "LOGS"], [0, "KNIFE", 5, "LOGS"], [5, "KNIFE", 1, "LOGS"]]) {
    const f = actor(t, [["KNIFE", 1], ["LOGS", 1]]);
    const cleared = t.mock.method(f.player, "clearPendingAction");
    await use(f, slot, item, target, other);
    tick(f, 2);
    assert.deepEqual([f.player.getCreationMenu() ?? null, f.messages, cleared.mock.callCount()], [null, [], 0], `${item} in ${slot} on ${other} in ${target}`);
  }
});

test("a tinderbox used twice on a log in one tick lights it", async (t) => {
  t.mock.method(Math, "random", () => 0); // the lighting roll succeeds
  const f = actor(t, [["TINDERBOX", 1], ["LOGS", 1]]);
  await use(f, 0, "TINDERBOX", 1, "LOGS");
  await use(f, 0, "TINDERBOX", 1, "LOGS");
  tick(f, 8);
  assert.ok(f.messages.includes("The fire catches and the logs begin to burn."), JSON.stringify(f.messages));
});

test("a pair nothing answers says so once and changes nothing; an item on its own slot says nothing", async (t) => {
  const f = actor(t, [["BUCKET", 1], ["LOBSTER", 1], ["COINS", 5]]);
  for (const [slot, item, target, other] of [[0, "BUCKET", 1, "LOBSTER"], [1, "LOBSTER", 0, "BUCKET"], [2, "COINS", 1, "LOBSTER"]]) {
    f.messages.length = 0;
    await use(f, slot, item, target, other);
    tick(f);
    assert.deepEqual(f.messages, [NOTHING], `${item} on ${other}`);
  }
  assert.deepEqual(ids(f, 3), [I.BUCKET, I.LOBSTER, I.COINS]);
  f.messages.length = 0;
  await use(f, 0, "BUCKET", 0, "BUCKET");
  tick(f);
  assert.deepEqual(f.messages, []);
});

test("a pair that makes something does not get the line", async (t) => {
  const f = actor(t, [["POT_OF_FLOUR", 1], ["SWAMP_TAR", 1]]);
  await use(f, 0, "POT_OF_FLOUR", 1, "SWAMP_TAR");
  tick(f, 2);
  assert.ok(f.inv.contains(I.RAW_SWAMP_PASTE));
  assert.ok(!f.messages.includes(NOTHING), JSON.stringify(f.messages));
});

const quest = (key) => require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((entry) => entry.key === key);

/** Handlers that answered without marking the use as handled, so the line would have followed theirs. */
const ANSWERS = [
  { name: "logs above the Firemaking level", items: [["TINDERBOX", 1], ["MAGIC_LOGS", 1]], level: 1,
    line: "You need a Firemaking level of at least 75 to light those logs." },
  { name: "two of Ungael's six notes", items: [["OLD_NOTES", 1], ["OLD_NOTES_2", 1]],
    line: "You need all six Ungael notes before you can combine them." },
  { name: "a dragonstone without a chisel", items: [["GLASSBLOWING_PIPE", 1], ["DRAGONSTONE", 1]],
    ready: (player) => { quest("dragon_slayer_ii").setStage(player, DS2.KEYS); player.setAttribute("dragon-slayer-ii:morytania-step", 4); },
    line: "You need a chisel to cut the dragonstone." },
  { name: "nerves that don't fit", items: [["AIR_NERVE", 1], ["DUST_NERVE", 1]],
    ready: (player) => { quest("desert_treasure_ii").setStage(player, 7); player.setAttribute("desert-treasure-ii:scar-rift-live-nerves", true); },
    line: "<col=e00a19>The nerves weren't compatible and crumble to dust." },
  { name: "sulphur in a two-dose defence potion", items: [["VOLCANIC_SULPHUR", 1], ["DEFENCE_POTION_2_", 1]],
    line: "The potion needs at least 3 doses." },
  { name: "the V sigil without the pipe", items: [["V_SIGIL_E_", 1], ["FREMENNIK_SHIELD", 1]],
    line: "You need a glassblowing pipe to work the lunar glass." },
  { name: "too few feathers for the prototype dart", items: [["FEATHER", 5], ["PROTOTYPE_DART_TIP", 1]],
    line: "You need 10 feathers to fletch the prototype dart." },
  { name: "the fruit blast without its fruit", items: [["COCKTAIL_SHAKER", 1], ["PINEAPPLE_CHUNKS", 1]],
    ready: (player) => quest("recipe_for_disaster").setStage(player, 1),
    line: "You need a cocktail shaker, pineapple, lemon and orange slices to make a fruit blast." },
  { name: "a ring of wealth scroll without the 50,000 coins", items: [["RING_OF_WEALTH_SCROLL", 1], ["RING_OF_WEALTH", 1]],
    line: "You need 50,000 coins to imbue this ring." },
  { name: "a ring of wealth scroll without the 50,000 coins, on a charged ring", items: [["RING_OF_WEALTH_SCROLL", 1], ["RING_OF_WEALTH_5_", 1]],
    line: "You need 50,000 coins to imbue this ring." },
];
for (const { name, items, level, ready, line } of ANSWERS) {
  test(`only the content's own answer: ${name}`, async (t) => {
    const f = actor(t, items, level);
    ready?.(f.player);
    f.messages.length = 0;
    await use(f, 0, items[0][0], 1, items[1][0]);
    tick(f);
    assert.deepEqual(f.messages, [line]);
  });
}
