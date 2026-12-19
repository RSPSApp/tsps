// From server/: node --test tests/reading-books-intro-continue.test.cjs (after yarn build).
//
// The Moonclan manual's Read has the player say a line first; Continue opens the book. Live opens the book and closes the
// chatbox on that tick (the PR author's RSProx capture of reading it, 2026-12-19, ticks 1377-1382: the player's line in
// chat_right (217), then on its continue `if_opensub toplevel:mainmodal id=book (392)` and `if_closesub chatbox:chatmodal
// id=chat_right (217)`). Ours left the line on screen under the book, and its continue ran on past the chain's end and shut
// the book (review of #8707). A real Player, PacketSender and DialogueManager: the unit test's fake chain cannot show it.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.chdir(path.resolve(__dirname, ".."));
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const core = PluginManager.getCoreApi();

const CHAT_RIGHT = 217;
const CHAT_RIGHT_CONTINUE = (CHAT_RIGHT << 16) | 5;
const BOOK = 392;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "..", "plugins"));
  core.RegionManager.init();
});

function reader() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(3300);
  p.setUsername("moonreader");
  p.setLocation(new core.Location(2099, 3915, 0));
  p.setRegistered(true);
  return p;
}

test("Continue on the Moonclan manual's line opens the book and closes the chatbox, as live does on that tick", () => {
  const p = reader();
  const manual = core.CacheDefinitions.getObjId("lunar_book");
  assert.ok(Number.isInteger(manual) && manual > 0, "the Moonclan manual's item id");
  const item = new core.Item(manual, 1);
  p.getInventory().add(item);
  const handled = PluginManager.emitItemAction({ player: p, interfaceId: core.Inventory.INTERFACE_ID, item, itemId: manual,
    slot: p.getInventory().getSlot(manual), clickType: 1, option: "Read", handled: false });
  assert.equal(handled, true, "Read is handled");
  const sender = p.getPacketSender();
  assert.equal(sender.getChatboxGroupId(), CHAT_RIGHT, "the player's line shows first");
  assert.notEqual(p.getInterfaceId(), BOOK, "the book waits for Continue");

  assert.equal(p.getDialogueManager().handleResume(CHAT_RIGHT_CONTINUE, -1), true);
  assert.equal(p.getInterfaceId(), BOOK, "Continue opens Basics of Magic");
  assert.equal(sender.getChatboxGroupId(), -1, "the line is gone from the chatbox");
  assert.ok(!p.getDialogueManager().getCurrent?.(), "no dialogue is left to continue");
  // A stray continue for the old line changes nothing: the book stays open.
  p.getDialogueManager().handleResume(CHAT_RIGHT_CONTINUE, -1);
  assert.equal(p.getInterfaceId(), BOOK, "the book is still open");
});
