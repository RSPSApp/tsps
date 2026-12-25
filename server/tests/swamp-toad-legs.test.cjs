// Run after `yarn build`: node --test tests/swamp-toad-legs.test.cjs
// #10320: Remove-legs on a swamp toad did nothing. Real engine: every plugin loaded, a real Player and Inventory, the
// click a client sends for the toad's own option.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const LINE = "You pull the legs off the toad. Poor toad. At least they'll grow back.";
let core;
let I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, index) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index); p.setUsername(`toad${index}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  const lines = [];
  const sender = p.getPacketSender(), typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => { lines.push([type, text]); return typed(type, text, ...rest); };
  return { p, lines, ids: () => p.getInventory().getItems().slice(0, 4).map((item) => item?.getId() ?? -1) };
}

function removeLegs(p, slot) {
  const item = p.getInventory().getItems()[slot];
  const clickType = core.CacheDefinitions.getItem(I.SWAMP_TOAD).inventoryActions.indexOf("Remove-legs") + 1;
  assert.ok(clickType > 0, "the cache offers Remove-legs");
  PM.emitItemAction({ player: p, item, interfaceId: core.CacheDefinitions.getComponentId("inventory:items"), itemId: I.SWAMP_TOAD, slot, clickType, option: "Remove-legs", handled: false });
}

test("Remove-legs turns the clicked toad into toad's legs in its slot, with the filtered line", (t) => {
  const { p, lines, ids } = player(t, 8951);
  p.getInventory().setItem(0, new core.Item(I.SWAMP_TOAD, 1));
  p.getInventory().setItem(2, new core.Item(I.SWAMP_TOAD, 1));
  removeLegs(p, 2);
  assert.deepEqual(ids(), [I.SWAMP_TOAD, -1, I.TOADS_LEGS, -1]);
  assert.deepEqual(lines, [[core.ChatType.SPAM, LINE]]);
  removeLegs(p, 0);
  assert.deepEqual(ids(), [I.TOADS_LEGS, -1, I.TOADS_LEGS, -1]);
});

test("a click whose toad has left the slot gives nothing", (t) => {
  const { p, lines, ids } = player(t, 8952);
  p.getInventory().setItem(1, new core.Item(I.TOADS_LEGS, 1));
  removeLegs(p, 1);
  removeLegs(p, 0);
  assert.deepEqual(ids(), [-1, I.TOADS_LEGS, -1, -1]);
  assert.deepEqual(lines, []);
});

test("a preset toad gives preset legs, a plain one plain legs", (t) => {
  const { p } = player(t, 8953);
  const preset = new core.Item(I.SWAMP_TOAD, 1);
  for (const meta of [core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META, core.Item.PRESET_META]) preset.setMetaValue(meta, true);
  p.getInventory().setItem(0, preset);
  p.getInventory().setItem(1, new core.Item(I.SWAMP_TOAD, 1));
  removeLegs(p, 0);
  removeLegs(p, 1);
  const [first, second] = p.getInventory().getItems();
  assert.deepEqual([first.getId(), second.getId()], [I.TOADS_LEGS, I.TOADS_LEGS]);
  assert.equal(first.isPresetItem(), true);
  assert.equal(first.isUntradeable(), true);
  assert.equal(second.isPresetItem(), false);
});
