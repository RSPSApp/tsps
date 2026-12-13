// Run after `yarn build`: node --test tests/boots-of-brimstone.test.cjs
//
// Boots of brimstone (docs/boots-of-brimstone.md): a Drake's claw on boots of stone, with the Wiki
// transcript's texts and the timing, slot and effects of the captured Dragon hunter lance
// combination (rsprox 1532, rev 224, ticks 94-103).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { DoubleItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/DoubleItemStatementDialogue");
const { ItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { ActionDialogue } = require("../dist/game/model/dialogues/entries/impl/ActionDialogue");

const Boots = require("../plugins/items/BootsOfBrimstone.plugin");

let prompt = null;

before(async () => {
  await CachePipeline.initialize(process.cwd());
  const api = PluginManager.createApi("BootsOfBrimstoneTest");
  api.sendMultiChatboxPrompt = (player, title, ...pairs) => {
    prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), callbacks: pairs.filter((_, i) => i % 2 === 1) };
    return true;
  };
  Boots.register(api);
});

function fixture(t, slots) {
  const player = new Player(null);
  const inventory = player.getInventory();
  slots.forEach((id, slot) => { if (id != null) inventory.setItem(slot, new Item(id, 1)); });
  const chains = [];
  const sounds = [];
  const tasks = [];
  const closes = [];
  const sender = new Proxy({}, {
    get: (_, name) => {
      if (name === "sendSound") return (...args) => { sounds.push(args); return sender; };
      if (name === "sendInterfaceRemoval") return () => { closes.push(1); return sender; };
      return () => sender;
    },
  });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player.getDialogueManager(), "startDialogues", (chain) => chains.push([...chain.getDialogues().values()]));
  const animations = [];
  const graphics = [];
  t.mock.method(player, "performAnimation", (a) => animations.push(a.getId()));
  t.mock.method(player, "performGraphic", (g) => graphics.push(g.getId()));
  t.mock.method(TaskManager, "submit", (task) => tasks.push(task));
  prompt = null;
  const use = (usedSlot, withSlot) => {
    const items = inventory.getItems();
    const event = {
      player, usedItem: items[usedSlot], usedItemId: items[usedSlot].getId(), usedItemSlot: usedSlot,
      usedWithItem: items[withSlot], usedWithItemId: items[withSlot].getId(), usedWithItemSlot: withSlot,
    };
    return PluginManager.emitItemOnItem(event);
  };
  const runTasks = () => { while (tasks.length) tasks.shift().execute(); };
  const ids = () => inventory.getItems().map((item) => (item && item.getId() >= 0 ? item.getId() : null));
  return { player, inventory, chains, sounds, tasks, closes, animations, graphics, use, runTasks, ids };
}

function openMenu(f, usedSlot, withSlot) {
  assert.equal(f.use(usedSlot, withSlot), true);
  assert.equal(f.chains.length, 1);
  const [box, action] = f.chains[0];
  assert.ok(box instanceof DoubleItemStatementDialogue);
  assert.ok(action instanceof ActionDialogue);
  action.send(f.player);
  assert.ok(prompt, "the Proceed / Cancel menu follows the box");
  return box;
}

test("the claw on the boots warns with both items and the menu, consuming nothing", (t) => {
  const f = fixture(t, [null, null, I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
  const box = openMenu(f, 2, 3);
  assert.deepEqual(box.getItemIds(), [I.BOOTS_OF_STONE, I.DRAKES_CLAW]);
  assert.equal(box.getText(), "Are you sure you wish to alchemically combine the Boots of stone and Drake's claw to create Boots of Brimstone? This cannot be reversed.");
  assert.equal(prompt.title, "Select an option");
  assert.deepEqual(prompt.options, ["Proceed with the alchemical combination.", "Cancel."]);
  assert.deepEqual(f.ids().slice(0, 4), [null, null, I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
  assert.equal(f.tasks.length, 0);
});

test("Proceed combines one tick later: the new boots in the claw's slot, the old ones gone, with the effects", (t) => {
  const f = fixture(t, [I.BOOTS_OF_STONE, null, null, null, I.DRAKES_CLAW]);
  openMenu(f, 4, 0);
  prompt.callbacks[0]();
  assert.equal(f.ids()[4], I.DRAKES_CLAW, "nothing changes before the next tick");
  assert.equal(f.tasks.length, 1);
  assert.equal(f.tasks[0].getDelay?.() ?? f.tasks[0].delay, 1);
  f.runTasks();
  assert.equal(f.ids()[0], null);
  assert.equal(f.ids()[4], I.BOOTS_OF_BRIMSTONE);
  assert.equal(f.inventory.getAmount(I.BOOTS_OF_BRIMSTONE), 1);
  assert.deepEqual(f.animations, [4462]);
  assert.deepEqual(f.graphics, [759]);
  assert.deepEqual(f.sounds, [[140, 1, 0]]);
  const [result] = f.chains[1];
  assert.ok(result instanceof ItemStatementDialogue);
  assert.equal(result.getItemId?.() ?? result.itemId, I.BOOTS_OF_BRIMSTONE);
  assert.equal(result.getText?.() ?? result.text,
    "You successfully combine the Boots of stone and Drake's claw to create Boots of Brimstone.");
});

test("the boots used on the claw opens the same warning", (t) => {
  const f = fixture(t, [I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
  const box = openMenu(f, 1, 0);
  assert.deepEqual(box.getItemIds(), [I.BOOTS_OF_STONE, I.DRAKES_CLAW]);
});

test("Cancel keeps both items", (t) => {
  const f = fixture(t, [I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
  openMenu(f, 0, 1);
  prompt.callbacks[1]();
  f.runTasks();
  assert.deepEqual(f.ids().slice(0, 2), [I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
  assert.deepEqual(f.animations, []);
});

test("if the boots leave the inventory before the tick, nothing is consumed", (t) => {
  const f = fixture(t, [I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
  openMenu(f, 0, 1);
  prompt.callbacks[0]();
  f.inventory.setItem(1, new Item(-1, 0));
  f.runTasks();
  assert.deepEqual(f.ids().slice(0, 2), [I.DRAKES_CLAW, null]);
  assert.deepEqual(f.animations, []);
  assert.equal(f.closes.length, 1, "the menu is closed when nothing can be combined");
});

test("noted ingredients are not combined", (t) => {
  const f = fixture(t, [I.DRAKES_CLAW, I.BOOTS_OF_STONE_2]);
  assert.equal(f.use(0, 1), false);
  assert.equal(f.chains.length, 0);
});

test("a preset copy is refused and never consumed", (t) => {
  const f = fixture(t, [I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
  const messages = [];
  t.mock.method(f.player, "sendMessage", (message) => messages.push(message));
  f.inventory.getItems()[1].setMetaValue(Item.PRESET_META, true);
  f.use(0, 1);
  assert.deepEqual(messages, ["Preset items cannot be used for this."]);
  assert.equal(f.chains.length, 0);
  assert.deepEqual(f.ids().slice(0, 2), [I.DRAKES_CLAW, I.BOOTS_OF_STONE]);
});
