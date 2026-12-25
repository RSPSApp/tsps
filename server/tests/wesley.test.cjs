// Run after `yarn build`: node --test tests/wesley.test.cjs
// Wesley in Nardah crushes items for 50 coins each. rsprox.net recordings 1834 (ticks 3969-3972, 4156-4163) and
// 1788 (tick 17639), rev 227: the "Crush 1 / Crush X / Crush <held> / Cancel" menu, noted in -> noted out, the
// objectbox line. Transcript:Wesley: his refusals and the lava scale warning. Real Players and inventories.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const Wesley = require("../plugins/npcs/Wesley.plugin");

const { useOnWesley, onDialogueAction, data } = Wesley._test;
let core;
const emitted = [];
let menu = null;
const WESLEY = 7369;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  const api = new Proxy({ core,
    emitCustomEvent: (name, request) => emitted.push({ name, ...request }),
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      menu = { title, labels: pairs.filter((_, i) => i % 2 === 0), pick: (label) => pairs[pairs.indexOf(label) + 1](player) };
      return true;
    },
  }, { get: (object, name) => object[name] ?? (() => {}) });
  Wesley._test.start(api);
});

beforeEach(() => {
  emitted.length = 0;
  menu = null;
});

const obj = (name) => core.CacheDefinitions.getObjId(name);
const note = (name) => core.ItemDefinition.forId(obj(name)).getNoteId();

function player(contents) {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  p.setUsername("wesleytest");
  p.setLocation(new core.Location(3429, 2910, 0));
  const boxes = [];
  p.getDialogueManager().startDialogues = (builder) => {
    const first = [...builder.getDialogues().values()][0];
    boxes.push({ itemId: first.getItemId?.(), text: first.getText?.() ?? first.text });
  };
  let amountAction = null;
  p.setEnteredAmountAction = (action) => { amountAction = action; };
  p.enterAmount = (amount) => amountAction.execute(amount);
  contents.forEach(([id, amount, meta], slot) => p.getInventory().setItem(slot, new core.Item(id, amount, meta)));
  return { p, boxes, held: (id) => p.getInventory().getAmount(id) };
}

const use = (p, itemId) => useOnWesley({ player: p, itemId, npcId: WESLEY, definition: core.NpcDefinition.forId(WESLEY) });
const lines = () => emitted.filter((e) => e.name === "npc-dialogue:start").map((e) => e.variant);

test("data: every Wiki row names a real item and product", () => {
  for (const entry of data().crushes) {
    assert.ok(entry.itemId > 0, entry.item);
    assert.ok(entry.productId > 0, entry.product);
  }
});

test("as recorded (1834 t3969): 250 noted blue dragon scales -> the menu, then 250 noted dust and 12,500 coins", () => {
  const { p, boxes, held } = player([[note("blue_dragon_scale"), 250], [995, 20000]]);
  use(p, note("blue_dragon_scale"));
  assert.equal(menu.title, "Select an option");
  assert.deepEqual(menu.labels, ["Crush 1: 50 coins", "Crush X: 50 coins each", "Crush 250: 12,500 coins", "Cancel"]);
  menu.pick("Crush 250: 12,500 coins");
  assert.equal(held(note("blue_dragon_scale")), 0);
  assert.equal(held(note("dragon_scale_dust")), 250);
  assert.equal(held(995), 7500);
  assert.deepEqual(boxes, [{ itemId: obj("dragon_scale_dust"), text: "Wesley puts your items in his mortar and crushes them. You pay him 12,500 coins." }]);
});

test("as recorded (1834 t4156): noted superior dragon bones become noted crushed superior dragon bones", () => {
  const { p, held } = player([[note("dragon_bones_superior"), 44], [995, 2200]]);
  use(p, note("dragon_bones_superior"));
  menu.pick("Crush 44: 2,200 coins");
  assert.equal(held(note("crushed_dragon_bones")), 44);
  assert.equal(held(995), 0);
});

test("Crush 1 on unnoted items: one crushed in place, the singular line", () => {
  const { p, boxes, held } = player([[obj("unicorn_horn"), 1], [obj("unicorn_horn"), 1], [995, 100]]);
  use(p, obj("unicorn_horn"));
  menu.pick("Crush 1: 50 coins");
  assert.equal(held(obj("unicorn_horn")), 1);
  assert.equal(held(obj("unicorn_horn_dust")), 1);
  assert.equal(held(995), 50);
  assert.equal(boxes[0].text, "Wesley puts your item in his mortar and crushes it. You pay him 50 coins.");
});

test("Crush X crushes the amount entered, at most what is held and paid for", () => {
  const { p, held } = player([[note("chocolate_bar"), 300], [995, 500]]);
  use(p, note("chocolate_bar"));
  menu.pick("Crush X: 50 coins each");
  p.enterAmount(20);
  assert.equal(held(note("chocolate_dust")), 10, "500 coins pay for 10");
  assert.equal(held(note("chocolate_bar")), 290);
  assert.equal(held(995), 0);
});

test("Transcript:Wesley: anything else, or without 50 coins, gets his line and no menu", () => {
  const other = player([[obj("bones"), 1], [995, 100]]);
  use(other.p, obj("bones"));
  assert.equal(menu, null);
  const poor = player([[obj("unicorn_horn"), 1], [995, 49]]);
  use(poor.p, obj("unicorn_horn"));
  assert.equal(menu, null);
  assert.deepEqual(lines(), ["using-something-on-him-that-he-does-not-crush", "using-something-on-him-without-enough-coins"]);
  assert.equal(poor.held(obj("unicorn_horn")), 1);
  const preset = player([[obj("unicorn_horn"), 1, { [core.Item.PRESET_META]: true }], [995, 100]]);
  use(preset.p, obj("unicorn_horn"));
  assert.equal(menu, null);
  assert.equal(lines()[2], "using-something-on-him-that-he-does-not-crush", "a preset's copy");
});

test("Transcript:Wesley: lava scales play his warning; its crush box is the crush, 3 shards a scale", () => {
  const { p, held } = player([[obj("lava_scale"), 1], [obj("lava_scale"), 1], [995, 1000]]);
  use(p, obj("lava_scale"));
  menu.pick("Crush 2: 100 coins");
  assert.deepEqual(lines(), ["using-lava-scales-on-him"]);
  assert.equal(held(obj("lava_scale")), 2, "nothing crushed before he is answered");
  const step = { player: p, npcId: WESLEY, kind: "message", text: "Wesley puts your item[s] in his mortar and crushes it. You pay him [amount] coins." };
  onDialogueAction(step);
  assert.equal(held(obj("lava_scale")), 0);
  assert.equal(held(obj("lava_shard")), 6);
  assert.equal(held(995), 900);
  assert.equal(step.text, "Wesley puts your items in his mortar and crushes them. You pay him 100 coins.");
  assert.deepEqual(step.box, { items: [obj("lava_shard")] });
  const again = { player: p, npcId: WESLEY, kind: "message", text: "x" };
  onDialogueAction(again);
  assert.equal(again.text, "x", "nothing pending: another message step is left alone");
});

test("other NPCs are left to their own handlers", () => {
  const { p } = player([[obj("unicorn_horn"), 1], [995, 100]]);
  const event = { player: p, itemId: obj("unicorn_horn"), npcId: 3000, definition: core.NpcDefinition.forId(3000) };
  useOnWesley(event);
  assert.equal(event.handled, undefined);
  assert.equal(menu, null);
});
