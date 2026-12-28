// Run after `yarn build`: node --test tests/ornament-kits-revert-confirm.test.cjs
//
// Reverting a dyed Lost bag or Amulet of the Eye asks first, in two screens (Transcript:Lost bag,
// Transcript:Amulet of the Eye): an item box "Are you sure you wish to revert your ...? The dye used
// will not be returned.", then a Yes/No titled "Revert your Lost bag?" / "Revert your Amulet of the
// Eye?", and Yes reverts it in a box showing the colour it was.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Item } = require("../dist/game/model/Item");
const { ItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const OrnamentKits = require("../plugins/items/OrnamentKits.plugin");

const ROWS = [
  { base: 26912, result: 26984, title: "Revert your Lost bag?", message: "Your Lost bag has been reverted.", confirm: "Are you sure you wish to revert your Lost bag? The dye used will not be returned." },
  { base: 26912, result: 26986, title: "Revert your Lost bag?", message: "Your Lost bag has been reverted.", confirm: "Are you sure you wish to revert your Lost bag? The dye used will not be returned." },
  { base: 26912, result: 26988, title: "Revert your Lost bag?", message: "Your Lost bag has been reverted.", confirm: "Are you sure you wish to revert your Lost bag? The dye used will not be returned." },
  { base: 26914, result: 26990, title: "Revert your Amulet of the Eye?", message: "Your Amulet of the Eye has been reverted.", confirm: "Are you sure you wish to revert your Amulet of the Eye? The dye used will not be returned." },
  { base: 26914, result: 26992, title: "Revert your Amulet of the Eye?", message: "Your Amulet of the Eye has been reverted.", confirm: "Are you sure you wish to revert your Amulet of the Eye? The dye used will not be returned." },
  { base: 26914, result: 26994, title: "Revert your Amulet of the Eye?", message: "Your Amulet of the Eye has been reverted.", confirm: "Are you sure you wish to revert your Amulet of the Eye? The dye used will not be returned." },
];

let core, revert, reverted;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  reverted = [];
  OrnamentKits.register({
    core,
    log() {},
    onItemOnItem() {},
    onItemAction: (handler) => {
      if (typeof handler === "function") revert = handler;
    },
    onCustomEvent() {},
    onPlayerDeathItemDrop() {},
    emitCustomEvent: (name, payload) => { if (name === "ornament-kits:reverted") reverted.push(payload); },
  });
});

function player(coloredId, meta = { note: "kept" }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(8300 + Math.floor(Math.random() * 900));
  p.setUsername("revertqa");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  const item = new Item(coloredId, 1, meta);
  p.getInventory().setItem(0, item);
  return { p, item };
}

function open(p, item) {
  const event = { player: p, item, itemId: item.getId(), option: "Revert", handled: false };
  revert(event);
  assert.equal(event.handled, true);
  return p.getDialogueManager().getCurrent();
}

test("every dyed bag and Amulet of the Eye asks in the two documented screens and reverts on Yes", () => {
  for (const row of ROWS) {
    reverted.length = 0;
    const { p, item } = player(row.result);
    const confirm = open(p, item);
    assert.ok(confirm instanceof ItemStatementDialogue, `${row.result} confirmation box`);
    assert.equal(confirm.getItemId(), row.result);
    assert.equal(confirm.getText(), row.confirm);
    assert.equal(item.getId(), row.result, "nothing changes before the answer");
    p.getDialogueManager().advance();
    const menu = p.getDialogueManager().getCurrent();
    assert.ok(menu instanceof OptionDialogue, `${row.result} Yes/No menu`);
    assert.equal(menu.getTitle(), row.title);
    assert.deepEqual(menu.getOptions(), ["Yes.", "No."]);
    assert.equal(p.getDialogueManager().handleResume(OptionDialogue.OPTIONS_WIDGET_ID, 1), true);
    assert.equal(item.getId(), row.base);
    assert.deepEqual(item.getMeta(), { note: "kept" }, "metadata survives the revert");
    assert.equal(p.getInventory().getAmount(row.base), 1);
    assert.equal(p.getInventory().getAmount(row.result), 0);
    const done = p.getDialogueManager().getCurrent();
    assert.ok(done instanceof ItemStatementDialogue, `${row.result} success box`);
    assert.equal(done.getItemId(), row.result, "the box shows the colour it was");
    assert.equal(done.getText(), row.message);
    assert.equal(reverted.length, 1);
    assert.equal(reverted[0].player, p);
    assert.equal(reverted[0].previousId, row.result);
    assert.equal(reverted[0].result, row.base);
  }
});

test("No leaves the dyed item alone and closes the question", () => {
  for (const row of ROWS) {
    reverted.length = 0;
    const { p, item } = player(row.result);
    open(p, item);
    p.getDialogueManager().advance();
    assert.equal(p.getDialogueManager().handleResume(OptionDialogue.OPTIONS_WIDGET_ID, 2), true);
    assert.equal(item.getId(), row.result);
    assert.equal(p.getInventory().getAmount(row.result), 1);
    assert.equal(reverted.length, 0);
    assert.equal(p.getDialogueManager().isActive(), false);
  }
});

test("Yes does nothing if the item moved or changed while the question was open", () => {
  for (const change of ["removed", "changed"]) {
    reverted.length = 0;
    const { p, item } = player(26984);
    open(p, item);
    p.getDialogueManager().advance();
    if (change === "removed") p.getInventory().deleteAtSlot(0, 1);
    if (change === "changed") item.setId(26912);
    assert.equal(p.getDialogueManager().handleResume(OptionDialogue.OPTIONS_WIDGET_ID, 1), true);
    if (change === "removed") {
      assert.equal(p.getInventory().getAmount(26984), 0);
      assert.equal(p.getInventory().getAmount(26912), 0);
    } else {
      assert.equal(item.getId(), 26912);
    }
    assert.equal(reverted.length, 0, change);
  }
});
