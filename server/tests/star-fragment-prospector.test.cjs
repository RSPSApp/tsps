// Run after `yarn build`: node --test tests/star-fragment-prospector.test.cjs
// Star fragment used on a Prospector piece: the Wiki transcript's confirmation, then the golden
// piece (https://oldschool.runescape.wiki/w/Transcript:Star_fragment). Both cache ids of each
// piece (Motherlode Mine and Volcanic Mine) recolour; a golden piece and a cancelled or stale
// confirmation change nothing.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
// Server startup brings every plugin to its registered state; keep its config page off the shared port.
process.env.WORLD_ADMIN_PORT = "0";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");

// The Wiki transcript, verbatim (including its "reversable").
const COMBINE_TEXT = "Combining a Star fragment with a piece of Prospector equipment will recolour that piece gold. The Star fragment will be destroyed, and the process will not be reversable.";
const QUESTION = "Proceed with the recolour?";
const RESULT_TEXT = "You use a Star fragment to recolour a piece of your Prospector equipment gold.";

let core;
let nextIndex = 9600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A real player and connection; the item use and the dialogue answers arrive as client packets. */
function fixture(t, itemIds = []) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.setIndex(nextIndex++);
  player.setUsername(`prospector${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setNeedsPlacement(false);
  for (const id of itemIds) player.getInventory().adds(id, 1);
  t.after(() => {
    player.closeInterruptibleInterfaces();
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection };
}

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);

async function useFragment(f, fragmentSlot, pieceSlot) {
  await f.connection.dispatch([{
    type: "inventory_use_on", slot: fragmentSlot, itemId: core.ItemIdentifiers.STAR_FRAGMENT,
    target: { kind: "inventory", slot: pieceSlot },
  }]);
  f.connection.processTurnPackets();
}

/** A Continue (childIndex -1) or an option choice (Yes. = 1, No. = 2) on the chatbox, as the client sends it. */
async function answer(f, childIndex = -1) {
  const widgetId = childIndex < 0 ? (f.player.getPacketSender().getChatboxGroupId() << 16) | 5 : OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex }]);
  f.connection.processTurnPackets();
}

/** Opens the confirmation from a carried fragment and piece. */
async function ask(f, pieceId) {
  await useFragment(f, slotOf(f, core.ItemIdentifiers.STAR_FRAGMENT), slotOf(f, pieceId));
  const box = f.player.getDialogueManager().getCurrent();
  assert.ok(box instanceof core.DoubleItemStatementDialogue, "the two-item box opens");
  assert.deepEqual(box.getItemIds(), [pieceId, core.ItemIdentifiers.STAR_FRAGMENT], "the piece and the fragment, as the transcript shows them");
  assert.equal(box.getText(), COMBINE_TEXT);
  await answer(f);
  const menu = f.player.getDialogueManager().getCurrent();
  assert.ok(menu instanceof OptionDialogue, "the confirmation follows");
  assert.equal(menu.getTitle(), QUESTION);
  assert.deepEqual(menu.getOptions(), ["Yes.", "No."]);
  return menu;
}

test("both cache ids of every piece recolour to its golden piece, destroying the fragment", async (t) => {
  const I = core.ItemIdentifiers;
  const pieces = [
    [I.PROSPECTOR_HELMET, I.GOLDEN_PROSPECTOR_HELMET],
    [I.PROSPECTOR_HELMET_3, I.GOLDEN_PROSPECTOR_HELMET],
    [I.PROSPECTOR_JACKET, I.GOLDEN_PROSPECTOR_JACKET],
    [I.PROSPECTOR_JACKET_3, I.GOLDEN_PROSPECTOR_JACKET],
    [I.PROSPECTOR_LEGS, I.GOLDEN_PROSPECTOR_LEGS],
    [I.PROSPECTOR_LEGS_3, I.GOLDEN_PROSPECTOR_LEGS],
    [I.PROSPECTOR_BOOTS, I.GOLDEN_PROSPECTOR_BOOTS],
    [I.PROSPECTOR_BOOTS_3, I.GOLDEN_PROSPECTOR_BOOTS],
  ];
  for (const [plain, golden] of pieces) {
    const f = fixture(t, [I.STAR_FRAGMENT, plain]);
    await ask(f, plain);
    await answer(f, 1);
    assert.equal(f.player.getInventory().getAmount(golden), 1, `${plain} becomes ${golden}`);
    assert.equal(f.player.getInventory().getAmount(plain), 0);
    assert.equal(f.player.getInventory().getAmount(I.STAR_FRAGMENT), 0, "the fragment is destroyed");
    const result = f.player.getDialogueManager().getCurrent();
    assert.ok(result instanceof core.ItemStatementDialogue, "the result box shows the golden piece");
    assert.equal(result.getItemId(), golden);
    assert.equal(result.getText(), RESULT_TEXT);
    await answer(f);
    assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "the conversation ends");
  }
});

test("No. leaves the piece and the fragment alone", async (t) => {
  const I = core.ItemIdentifiers;
  const f = fixture(t, [I.STAR_FRAGMENT, I.PROSPECTOR_JACKET]);
  await ask(f, I.PROSPECTOR_JACKET);
  await answer(f, 2);
  assert.equal(f.player.getInventory().getAmount(I.PROSPECTOR_JACKET), 1);
  assert.equal(f.player.getInventory().getAmount(I.STAR_FRAGMENT), 1);
  assert.equal(f.player.getInventory().getAmount(I.GOLDEN_PROSPECTOR_JACKET), 0);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
});

test("a fragment used on a golden piece does nothing", async (t) => {
  const I = core.ItemIdentifiers;
  const f = fixture(t, [I.STAR_FRAGMENT, I.GOLDEN_PROSPECTOR_HELMET]);
  await useFragment(f, slotOf(f, I.STAR_FRAGMENT), slotOf(f, I.GOLDEN_PROSPECTOR_HELMET));
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "no dialogue opens");
  assert.equal(f.player.getInventory().getAmount(I.STAR_FRAGMENT), 1);
  assert.equal(f.player.getInventory().getAmount(I.GOLDEN_PROSPECTOR_HELMET), 1);
});

test("a piece and the fragment dragged to other slots while the question is open still recolour", async (t) => {
  const I = core.ItemIdentifiers;
  const f = fixture(t, [I.STAR_FRAGMENT, I.PROSPECTOR_LEGS]);
  await ask(f, I.PROSPECTOR_LEGS);
  // The inventory is not locked by the chatbox: move both items to fresh slots.
  f.player.getInventory().swap(slotOf(f, I.STAR_FRAGMENT), 10);
  f.player.getInventory().swap(slotOf(f, I.PROSPECTOR_LEGS), 11);
  assert.equal(slotOf(f, I.STAR_FRAGMENT), 10, "the fragment moved");
  assert.equal(slotOf(f, I.PROSPECTOR_LEGS), 11, "the piece moved");
  await answer(f, 1);
  assert.equal(f.player.getInventory().getAmount(I.GOLDEN_PROSPECTOR_LEGS), 1);
  assert.equal(f.player.getInventory().getAmount(I.STAR_FRAGMENT), 0);
});

test("a fragment or piece taken away before Yes recolours nothing", async (t) => {
  const I = core.ItemIdentifiers;
  for (const removed of [I.STAR_FRAGMENT, I.PROSPECTOR_BOOTS]) {
    const f = fixture(t, [I.STAR_FRAGMENT, I.PROSPECTOR_BOOTS]);
    await ask(f, I.PROSPECTOR_BOOTS);
    f.player.getInventory().deleteNumber(removed, 1);
    await answer(f, 1);
    assert.equal(f.player.getInventory().getAmount(I.GOLDEN_PROSPECTOR_BOOTS), 0, `no recolour without the ${removed}`);
    assert.equal(f.player.getInventory().getAmount(I.PROSPECTOR_BOOTS), removed === I.PROSPECTOR_BOOTS ? 0 : 1);
    assert.equal(f.player.getInventory().getAmount(I.STAR_FRAGMENT), removed === I.STAR_FRAGMENT ? 0 : 1);
    assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "the cancelled question closes with no result box");
  }
});

test("a second use while the question is open replaces it, so only the later piece recolours", async (t) => {
  const I = core.ItemIdentifiers;
  const f = fixture(t, [I.STAR_FRAGMENT, I.PROSPECTOR_HELMET, I.PROSPECTOR_JACKET]);
  await ask(f, I.PROSPECTOR_HELMET);
  // The same fragment on another piece while the first question is open.
  await useFragment(f, slotOf(f, I.STAR_FRAGMENT), slotOf(f, I.PROSPECTOR_JACKET));
  const box = f.player.getDialogueManager().getCurrent();
  assert.deepEqual(box.getItemIds(), [I.PROSPECTOR_JACKET, I.STAR_FRAGMENT], "the question now names the jacket");
  await answer(f);
  await answer(f, 1);
  assert.equal(f.player.getInventory().getAmount(I.GOLDEN_PROSPECTOR_JACKET), 1);
  assert.equal(f.player.getInventory().getAmount(I.PROSPECTOR_HELMET), 1, "the replaced question does not recolour the helmet");
  assert.equal(f.player.getInventory().getAmount(I.STAR_FRAGMENT), 0);
  // The result box is a statement, not a second menu: close it and nothing more changes.
  assert.ok(f.player.getDialogueManager().getCurrent() instanceof core.ItemStatementDialogue);
  await answer(f);
  assert.equal(f.player.getInventory().getAmount(I.GOLDEN_PROSPECTOR_JACKET), 1);
});
