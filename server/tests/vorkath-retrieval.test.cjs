// Run with: node --test server/tests/vorkath-retrieval.test.cjs
// Torfinn's item retrieval (Retrieval.Vorkath) against a stub api: no server boot needed. What every service does (the
// fee, the interface, saves) is in hydra-guardians-retrieval.test.cjs, with the real engine.
const assert = require("node:assert/strict");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const Retrieval = require("../plugins/bosses/vorkath/Retrieval.Vorkath");
const Storage = require("../plugins/items/storage/Common.StorageItems");

class Item {
  constructor(id, amount = 1, meta = null) { this.id = id; this.amount = amount; this.meta = meta; }
  getId() { return this.id; }
  getAmount() { return this.amount; }
  getMeta() { return this.meta; }
}

const hooks = {};

const core = {
  Item,
  CacheDefinitions: {
    getComponentId: (name) => name,
    getVarpId: (name) => name,
    getVarbitId: (name) => (name === "option_item_retrieval_warning_disabled" ? 14700 : -1),
    getItem: (id) => ({ name: id === 3159 ? "Fish barrel" : `item ${id}` }),
  },
  Task: class { constructor(delay, key) { this.key = key; } stop() {} },
  TaskManager: { submit: (task) => { hooks.task = task; } },
  DialogueChainBuilder: class { add(...entries) { this.entries = entries; return this; } },
  NpcDialogue: class { constructor(index, npcId, text) { this.npcId = npcId; this.text = text; } },
};

const api = {
  core,
  persistAttribute() {},
  onPlayerDeathDrops: (fn) => { hooks.drops = fn; },
  onPlayerBeforeDeath: (fn) => { hooks.beforeDeath = fn; },
  onNpcInteraction: (name, ops) => { hooks.npc = { name, ops }; },
  onInterfaceActionButton() {},
  onCustomEvent: (name, fn) => { (hooks.events ??= {})[name] = fn; },
  onPlayerLogin: (fn) => { hooks.login = fn; },
  onNpcDialogueCondition: (fn) => { hooks.condition = fn; },
  emitCustomEvent() {},
};
Retrieval.attach(api);
Storage.init(api);
Storage.register({ key: "test-fish-barrel", names: ["Fish barrel"], followsOnDeath: true });

function fakePlayer() {
  const attributes = new Map();
  const player = {
    messages: [],
    dialogue: null,
    getUsername: () => "Z-Kris",
    getDisplayName: () => "Z-Kris",
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (text) => player.messages.push(text),
    getDialogueManager: () => ({ startDialogues: (chain) => { player.dialogue = chain.entries[0]; } }),
    getPacketSender: () => sender,
  };
  const sender = {};
  return player;
}

const at = (x, y, z = 0) => ({ getX: () => x, getY: () => y, getZ: () => z });
const CRATER = at(2272, 4060);
const RELLEKKA = at(2640, 3697);

function die(player, location, items = [], untradeables = [], killer = null) {
  const event = { player, killer, location, items: [...items], untradeables: [...untradeables], layout: {} };
  hooks.drops(event);
  hooks.task?.execute();
  hooks.task = null;
  return event;
}

const collect = (player) => hooks.npc.ops.Collect({ player, definition: { getId: () => 10405 } });

test("a death in the crater leaves everything lost with Torfinn, untradeables and meta included", () => {
  const player = fakePlayer();
  const event = die(player, CRATER,
    [new Item(4151), new Item(385), new Item(385), new Item(11212, 194)],
    [new Item(21907), new Item(4151, 1, { charges: 3 })]);
  assert.equal(event.items.length, 0, "nothing for the floor or a grave");
  assert.equal(event.untradeables.length, 0);
  assert.deepEqual(Retrieval.held(player).items, [
    { id: 4151, amount: 1 }, { id: 385, amount: 2 }, { id: 11212, amount: 194 },
    { id: 21907, amount: 1 }, { id: 4151, amount: 1, meta: { charges: 3 } },
  ]);
  assert.deepEqual(player.messages, ["Torfinn has retrieved some of your items. You can collect them from him in Rellekka."]);
});

test("a death elsewhere loses what he held and leaves the grave its items; a PvP kill too", () => {
  const player = fakePlayer();
  die(player, CRATER, [new Item(4151)]);
  const elsewhere = die(player, RELLEKKA, [new Item(385)]);
  assert.equal(Retrieval.held(player), null);
  assert.equal(elsewhere.items.length, 1, "the grave's");
  assert.equal(player.messages.length, 1, "no second notice");

  die(player, CRATER, [new Item(4151)]);
  const pvp = die(player, CRATER, [new Item(385)], [], fakePlayer());
  assert.equal(Retrieval.held(player), null);
  assert.equal(pvp.items.length, 1);
});

test("a second crater death replaces the older lot", () => {
  const player = fakePlayer();
  die(player, CRATER, [new Item(4151)]);
  die(player, CRATER, [new Item(385)]);
  assert.deepEqual(Retrieval.held(player).items, [{ id: 385, amount: 1 }]);
  die(player, CRATER, []);
  assert.equal(Retrieval.held(player), null, "a death with nothing lost still loses the lot");
});

test("Collect with nothing held: his transcript line", () => {
  const player = fakePlayer();
  assert.equal(collect(player), true);
  assert.equal(player.dialogue.npcId, 10405);
  assert.equal(player.dialogue.text, "I'm afraid I don't have anything for you Z-Kris. If I did have any of your items, but you died before collecting them, they'll now be lost.");
});

test("the item-retrieval query lists what he holds", () => {
  const player = fakePlayer();
  die(player, CRATER, [new Item(11212, 7)]);
  const request = { player, items: [] };
  hooks.events["item-retrieval:items"](request);
  assert.deepEqual(request.items, [{ itemId: 11212, amount: 7 }]);
});

test("a fish barrel's fish go to Torfinn with it, not left in an empty barrel", () => {
  const player = fakePlayer();
  player.setAttribute("storage-items:test-fish-barrel", [[383, 12]]);
  die(player, CRATER, [new Item(3159), new Item(4151)]);
  assert.deepEqual(Retrieval.held(player).items, [{ id: 3159, amount: 1 }, { id: 4151, amount: 1 }, { id: 383, amount: 12 }]);
  assert.equal(player.getAttribute("storage-items:test-fish-barrel"), null);
});

test("merged stacks stop at 2^31-1; the rest is a stack of its own", () => {
  const player = fakePlayer();
  die(player, CRATER, [new Item(11212, 2147483000), new Item(11212, 1000)]);
  assert.deepEqual(Retrieval.held(player).items, [{ id: 11212, amount: 2147483647 }, { id: 11212, amount: 353 }]);
});

test("a death another plugin handles doesn't leave a stale notice for the next one", () => {
  const player = fakePlayer();
  hooks.drops({ player, killer: null, location: CRATER, items: [new Item(4151)], untradeables: [], layout: {} });
  die(player, RELLEKKA, []);
  assert.deepEqual(player.messages, []);
});

// Wiki (Item Retrieval Service): players "will now be told of this when logging in"; rsprox 234/00833.txt:27.
test("logging in with items at Torfinn sends the recorded reminder, unless the setting turns it off", () => {
  const reminder = "<col=ff3045>You have items stored in an item retrieval service. Please visit Torfinn in Rellekka. If you die again before retrieving them, they will be lost.</col>";
  const player = fakePlayer();
  hooks.login({ player });
  assert.deepEqual(player.messages, [], "nothing held: no reminder");
  player.setAttribute("vorkath:retrieval", { items: [{ id: 11212, amount: 5 }] });
  const varbits = new Map();
  player.getPacketSender().getVarbit = (id) => varbits.get(id) ?? 0;
  hooks.login({ player });
  assert.deepEqual(player.messages, [reminder]);
  varbits.set(14700, 1);
  hooks.login({ player });
  assert.deepEqual(player.messages, [reminder], "the warning setting off: no reminder");
});

test("whether a death is his is decided as it starts: dying in the crater counts wherever the items drop, dying outside doesn't", () => {
  const player = fakePlayer();
  player.isDyingReturn = () => true;
  player.getLocation = () => CRATER;
  hooks.beforeDeath({ player });
  die(player, RELLEKKA, [new Item(4151)]);
  assert.deepEqual(Retrieval.held(player).items, [{ id: 4151, amount: 1 }]);

  player.getLocation = () => RELLEKKA;
  hooks.beforeDeath({ player });
  const event = die(player, CRATER, [new Item(385)]);
  assert.equal(Retrieval.held(player), null);
  assert.equal(event.items.length, 1, "the grave's");
});
