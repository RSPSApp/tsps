// Run after `yarn build`: node --test tests/drake-boots.test.cjs
//
// Boots of Brimstone and Devout boots (docs/drake-boots.md): a Drake's claw on boots of stone and a
// Drake's tooth on holy sandals, with the Wiki transcripts' texts and the timing, slot and effects of
// the captured Dragon hunter lance combination (rsprox 1532, rev 224, ticks 94-103); and the Devout
// boots' Dismantle.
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

const DrakeBoots = require("../plugins/items/DrakeBoots.plugin");

const PRESET_TEXT = "Preset items cannot be used for this.";
const RECIPES = [
  {
    name: "Boots of Brimstone", drop: I.DRAKES_CLAW, base: I.BOOTS_OF_STONE, notedBase: I.BOOTS_OF_STONE_2, result: I.BOOTS_OF_BRIMSTONE,
    confirm: "Are you sure you wish to alchemically combine the Boots of stone and Drake's claw to create Boots of Brimstone? This cannot be reversed.",
    success: "You successfully combine the Boots of stone and Drake's claw to create Boots of Brimstone.",
  },
  {
    name: "Devout boots", drop: I.DRAKES_TOOTH, base: I.HOLY_SANDALS, notedBase: I.HOLY_SANDALS_2, result: I.DEVOUT_BOOTS,
    confirm: "Are you sure you wish to alchemically combine the Holy sandals and Drake's tooth to create Devout boots?",
    success: "You successfully combine the Holy sandals and Drake's tooth to create Devout boots.",
  },
];

let core;
let prompt = null;

before(async () => {
  await CachePipeline.initialize(process.cwd());
  core = PluginManager.getCoreApi();
  const api = PluginManager.createApi("DrakeBootsTest");
  api.sendMultiChatboxPrompt = (player, title, ...pairs) => {
    prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), callbacks: pairs.filter((_, i) => i % 2 === 1) };
    return true;
  };
  DrakeBoots.register(api);
});

function fixture(t, slots) {
  const player = new Player(null);
  const inventory = player.getInventory();
  slots.forEach((id, slot) => { if (id != null) inventory.setItem(slot, new Item(id, 1)); });
  const f = { player, inventory, chains: [], sounds: [], tasks: [], messages: [], animations: [], graphics: [], closes: 0 };
  const sender = new Proxy({}, {
    get: (_, name) => (...args) => {
      if (name === "sendSound") f.sounds.push(args);
      if (name === "sendInterfaceRemoval") f.closes++;
      return sender;
    },
  });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "sendMessage", (message) => f.messages.push(message));
  t.mock.method(player.getDialogueManager(), "startDialogues", (chain) => f.chains.push([...chain.getDialogues().values()]));
  t.mock.method(player, "performAnimation", (a) => f.animations.push(a.getId()));
  t.mock.method(player, "performGraphic", (g) => f.graphics.push(g.getId()));
  t.mock.method(TaskManager, "submit", (task) => f.tasks.push(task));
  prompt = null;
  f.use = (usedSlot, withSlot) => {
    const items = inventory.getItems();
    return PluginManager.emitItemOnItem({
      player, usedItem: items[usedSlot], usedItemId: items[usedSlot].getId(), usedItemSlot: usedSlot,
      usedWithItem: items[withSlot], usedWithItemId: items[withSlot].getId(), usedWithItemSlot: withSlot,
    });
  };
  f.dismantle = (slot) => {
    const item = inventory.getItems()[slot];
    const index = core.CacheDefinitions.getItem(item.getId()).inventoryActions.indexOf("Dismantle");
    assert.ok(index >= 0, "the cache gives Devout boots a Dismantle option");
    return PluginManager.emitItemAction({
      player, interfaceId: core.Inventory.INTERFACE_ID, item, itemId: item.getId(), slot,
      clickType: index + 1, option: "Dismantle", handled: false,
    });
  };
  f.runTasks = () => { while (f.tasks.length) f.tasks.shift().execute(); };
  f.ids = () => inventory.getItems().map((item) => (item && item.getId() >= 0 ? item.getId() : null));
  return f;
}

/** Continues the box that is up, so the Proceed / Cancel menu shows; returns the box. */
function openMenu(f) {
  assert.equal(f.chains.length, 1);
  const [box, action] = f.chains[0];
  action.send(f.player);
  assert.ok(prompt, "the menu follows the box");
  assert.equal(prompt.title, "Select an option");
  return box;
}

for (const { name, drop, base, notedBase, result, confirm, success } of RECIPES) {
  for (const [order, used, target] of [["drop on footwear", 0, 1], ["footwear on drop", 1, 0]]) {
    test(`${name}, ${order}: asks with both items and the menu, consuming nothing`, (t) => {
      const f = fixture(t, [drop, base]);
      assert.equal(f.use(used, target), true);
      const box = openMenu(f);
      assert.ok(box instanceof DoubleItemStatementDialogue);
      assert.deepEqual(box.getItemIds(), [base, drop]);
      assert.equal(box.getText(), confirm);
      assert.deepEqual(prompt.options, ["Proceed with the alchemical combination.", "Cancel."]);
      assert.deepEqual(f.ids().slice(0, 2), [drop, base]);
      assert.equal(f.tasks.length, 0);
    });
  }

  test(`${name}: Proceed combines one tick later, in the drop's slot, with the effects`, (t) => {
    const f = fixture(t, [base, null, null, null, drop]);
    f.use(4, 0);
    openMenu(f);
    prompt.callbacks[0]();
    assert.equal(f.ids()[4], drop, "nothing changes before the next tick");
    assert.equal(f.tasks.length, 1);
    assert.equal(f.tasks[0].getDelay?.() ?? f.tasks[0].delay, 1);
    f.runTasks();
    assert.deepEqual(f.ids().slice(0, 5), [null, null, null, null, result]);
    assert.deepEqual(f.animations, [4462]);
    assert.deepEqual(f.graphics, [759]);
    assert.deepEqual(f.sounds, [[140, 1, 0]]);
    const [box] = f.chains[1];
    assert.ok(box instanceof ItemStatementDialogue);
    assert.equal(box.getItemId(), result);
    assert.equal(box.getText(), success);
  });

  test(`${name}: Cancel keeps both items`, (t) => {
    const f = fixture(t, [drop, base]);
    f.use(0, 1);
    openMenu(f);
    prompt.callbacks[1]();
    f.runTasks();
    assert.deepEqual(f.ids().slice(0, 2), [drop, base]);
    assert.equal(f.closes, 1);
  });

  test(`${name}: nothing is consumed if an item leaves before the tick`, (t) => {
    const f = fixture(t, [drop, base]);
    f.use(0, 1);
    openMenu(f);
    prompt.callbacks[0]();
    f.inventory.setItem(1, new Item(-1, 0));
    f.runTasks();
    assert.deepEqual(f.ids().slice(0, 2), [drop, null]);
    assert.deepEqual(f.animations, []);
  });

  test(`${name}: noted and preset copies don't combine`, (t) => {
    const noted = fixture(t, [drop, notedBase]);
    assert.equal(noted.use(0, 1), false);
    assert.equal(noted.chains.length, 0);

    const preset = fixture(t, [drop, base]);
    preset.inventory.getItems()[1].setMetaValue(Item.PRESET_META, true);
    preset.use(0, 1);
    assert.deepEqual(preset.messages, [PRESET_TEXT]);
    assert.equal(preset.chains.length, 0);
  });
}

test("the claw on holy sandals is not handled", (t) => {
  const f = fixture(t, [I.DRAKES_CLAW, I.HOLY_SANDALS]);
  assert.equal(f.use(0, 1), false);
});

test("Dismantle asks, then gives back the sandals and the tooth", (t) => {
  const f = fixture(t, [null, I.DEVOUT_BOOTS]);
  assert.equal(f.dismantle(1), true);
  const box = openMenu(f);
  assert.ok(box instanceof ItemStatementDialogue);
  assert.equal(box.getItemId(), I.DEVOUT_BOOTS);
  assert.equal(box.getText(), "Are you sure you wish to dismantle your Devout boots into Holy Sandals and a Drake Tooth?");
  assert.deepEqual(prompt.options, ["Proceed with the dismantling.", "Cancel."]);
  prompt.callbacks[0]();
  assert.deepEqual(f.ids().slice(0, 2), [null, I.DEVOUT_BOOTS], "nothing changes before the next tick");
  f.runTasks();
  assert.deepEqual(f.ids().slice(0, 3), [I.DRAKES_TOOTH, I.HOLY_SANDALS, null]);
  const [done] = f.chains[1];
  assert.ok(done instanceof DoubleItemStatementDialogue);
  assert.deepEqual(done.getItemIds(), [I.HOLY_SANDALS, I.DRAKES_TOOTH]);
  assert.equal(done.getText(), "You dismantle the Devout boots into Holy Sandals and a Drake Tooth.");
});

test("Dismantle: Cancel, a full inventory, a preset copy and boots that left all change nothing", (t) => {
  const cancelled = fixture(t, [I.DEVOUT_BOOTS]);
  cancelled.dismantle(0);
  openMenu(cancelled);
  prompt.callbacks[1]();
  cancelled.runTasks();
  assert.equal(cancelled.ids()[0], I.DEVOUT_BOOTS);

  const full = fixture(t, [I.DEVOUT_BOOTS, ...Array(27).fill(I.DRAKES_CLAW)]);
  full.dismantle(0);
  openMenu(full);
  prompt.callbacks[0]();
  full.runTasks();
  assert.equal(full.ids()[0], I.DEVOUT_BOOTS);
  assert.deepEqual(full.messages, ["You don't have enough inventory space to do that."]);

  const preset = fixture(t, [I.DEVOUT_BOOTS]);
  preset.inventory.getItems()[0].setMetaValue(Item.PRESET_META, true);
  preset.dismantle(0);
  assert.deepEqual(preset.messages, [PRESET_TEXT]);
  assert.equal(preset.chains.length, 0);

  const gone = fixture(t, [I.DEVOUT_BOOTS]);
  gone.dismantle(0);
  openMenu(gone);
  prompt.callbacks[0]();
  gone.inventory.setItem(0, new Item(-1, 0));
  gone.runTasks();
  assert.ok(gone.ids().every((id) => id === null));
});
