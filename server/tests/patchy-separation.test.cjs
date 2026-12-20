// Run after `yarn build`: node --test tests/patchy-separation.test.cjs
//
// A sewn piece used on Patchy, against normal-world rsprox_transcripts/231/03030.txt (rev 231): a hat eyepatch (8928)
// used on him at tick 9400 asks "You want me te separate these two for ye?", Yes|No (tick 9477). No (tick 9479): "No.",
// then "Fair enough. See you around!". Yes (ticks 9511-9514): "Yes."; on its Continue coins 447,401 -> 446,801, the
// right eye patch (1025) takes the piece's slot (14), the pirate's hat (2651) a free slot (16), no game message.
// Without 600 coins (ticks 9598-9606) Yes is followed by "I charge 600 coins te separate items, ..." and nothing changes.
// Real plugins, a real Player and Inventory, native item_on_npc and dialogue_continue packets through ClientConnection.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HOME = [3185, 3444];
const PATCHY = 5870;
const COINS = 995;
const EYE_PATCH = 1025;
const PIRATE_HAT = 2651;
const HAT_EYEPATCH = 8928;
const DARK_FLIPPERS = 25557;
const RAKE = 5341;
const QUESTION = "You want me te separate these two for ye?";
const REFUSAL = "I charge 600 coins te separate items, so if you don't have it you'll have to come back later!";
let core, next = 9960;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("patchy" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("members", true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0)); p.needsPlacement = false;
  const lines = [];
  const messages = [];
  const sender = p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, ...rest) => { lines.push(String(text)); return sendString(text, ...rest); });
  const sendTyped = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { messages.push(String(text)); return sendTyped(type, text, ...rest); });
  const sendGame = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text, ...rest) => { messages.push(String(text)); return sendGame(text, ...rest); });
  const c = new ClientConnection(channel); c.player = p;
  const npc = core.NPC.create(PATCHY, new core.Location(HOME[0] + 1, HOME[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => {
    core.World.getNpcs().remove(npc);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, npc, inv: p.getInventory(), lines, messages };
}

async function send(f, packet) { await f.c.dispatch([packet]); f.c.processTurnPackets(); }
function drain(f) {
  for (let i = 0; i < 6; i++) { core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process(); }
}
const pending = (f) => core.MultiChatboxPrompt.getPending(f.p);
const answer = async (f, option) => { await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option }); drain(f); };
const proceed = async (f) => { await send(f, { type: "dialogue_continue", widgetId: (f.p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }); drain(f); };

/** The capture's layout: rakes around the piece in slot 14, coins in 0, slot 16 free (plus `extra` free slots). */
function setUp(f, piece, { coins = 447401, free = [16] } = {}) {
  for (let i = 0; i < f.inv.capacity(); i++) f.inv.setItem(i, new core.Item(RAKE, 1));
  f.inv.setItem(0, coins > 0 ? new core.Item(COINS, coins) : new core.Item(-1, 0));
  f.inv.setItem(14, new core.Item(piece, 1));
  for (const slot of free) f.inv.setItem(slot, new core.Item(-1, 0));
  f.inv.refreshItems();
}
async function use(f, slot) {
  await send(f, { type: "item_on_npc", targetIndex: f.npc.getIndex(), itemId: f.inv.getItems()[slot].getId(), slot, widgetId: 149 << 16 });
  drain(f);
}
/** Continues to the Yes/No menu. */
async function toMenu(f) {
  for (let n = 0; n < 5 && !pending(f); n++) await proceed(f);
  assert.deepEqual(pending(f)?.options, ["Yes", "No"]);
}
const ids = (f) => f.inv.getItems().map((item) => item?.getId?.() ?? -1);

test("Yes (rec 231/03030 ticks 9511-9514): 600 coins go on Yes's Continue, the eye patch takes the piece's slot, the hat a free one", async (t) => {
  const f = actor(t);
  setUp(f, HAT_EYEPATCH);
  await use(f, 14);
  assert.ok(f.lines.includes(QUESTION), f.lines.join(" / "));
  await toMenu(f);
  await answer(f, 1);
  assert.ok(f.lines.includes("Yes."), f.lines.join(" / "));
  assert.equal(f.inv.getAmount(COINS), 447401, "nothing changes before Yes's Continue");
  assert.equal(f.inv.getItems()[14].getId(), HAT_EYEPATCH);
  await proceed(f);
  assert.equal(f.inv.getAmount(COINS), 446801);
  assert.equal(f.inv.getItems()[14].getId(), EYE_PATCH);
  assert.equal(f.inv.getItems()[16].getId(), PIRATE_HAT);
  assert.equal(f.inv.getAmount(HAT_EYEPATCH), 0);
  assert.equal(f.p.getDialogueManager().getCurrent() ?? null, null, "the chat closes");
  // The chat history logs the two dialogue lines ("<speaker>|<text>"); nothing else is sent.
  assert.deepEqual(f.messages.filter((text) => !text.includes("|")), [], "no game message");
});

test("No (rec 231/03030 tick 9479): \"No.\", \"Fair enough. See you around!\", nothing changes", async (t) => {
  const f = actor(t);
  setUp(f, HAT_EYEPATCH);
  const before = ids(f);
  await use(f, 14);
  await toMenu(f);
  await answer(f, 2);
  assert.ok(f.lines.includes("No."), f.lines.join(" / "));
  for (let n = 0; n < 3 && f.p.getDialogueManager().getCurrent(); n++) await proceed(f);
  assert.ok(f.lines.includes("Fair enough. See you around!"), f.lines.join(" / "));
  assert.deepEqual(ids(f), before);
  assert.equal(f.inv.getAmount(COINS), 447401);
});

test("Yes without 600 coins (rec 231/03030 ticks 9598-9606): Patchy's refusal, then the chat ends with nothing taken", async (t) => {
  for (const coins of [0, 599]) {
    const f = actor(t);
    setUp(f, HAT_EYEPATCH, { coins });
    const before = ids(f);
    await use(f, 14);
    await toMenu(f);
    await answer(f, 1);
    assert.ok(f.lines.includes("Yes."), f.lines.join(" / "));
    await proceed(f);
    assert.ok(f.lines.includes(REFUSAL), `${coins} coins: ${f.lines.join(" / ")}`);
    for (let n = 0; n < 3 && f.p.getDialogueManager().getCurrent(); n++) await proceed(f);
    assert.deepEqual(ids(f), before, `${coins} coins`);
    assert.equal(f.inv.getAmount(COINS), coins);
    assert.equal(f.p.getDialogueManager().getCurrent() ?? null, null, `${coins} coins: the chat closes`);
    assert.deepEqual(f.messages.filter((text) => !text.includes("|")), [], "no game message");
  }
});

test("Yes with the coins but no free slot (ours, not recorded): the inventory-space message, nothing taken", async (t) => {
  const f = actor(t);
  setUp(f, HAT_EYEPATCH, { free: [] });
  const before = ids(f);
  await use(f, 14);
  await toMenu(f);
  await answer(f, 1);
  await proceed(f);
  assert.ok(!f.lines.includes(REFUSAL), f.lines.join(" / "));
  assert.ok(f.messages.includes("Not enough space in your inventory."), f.messages.join(" / "));
  assert.deepEqual(ids(f), before);
  assert.equal(f.inv.getAmount(COINS), 447401);
  assert.equal(f.p.getDialogueManager().getCurrent() ?? null, null, "the chat closes");
});

test("Yes with exactly 600 coins and no other free slot (ours): paying frees the coins' slot for the second item", async (t) => {
  const f = actor(t);
  setUp(f, HAT_EYEPATCH, { coins: 600, free: [] });
  await use(f, 14);
  await toMenu(f);
  await answer(f, 1);
  await proceed(f);
  assert.equal(f.inv.getAmount(COINS), 0);
  assert.equal(f.inv.getItems()[14].getId(), EYE_PATCH);
  assert.equal(f.inv.getAmount(PIRATE_HAT), 1);
  assert.ok(!f.messages.includes("Not enough space in your inventory."));
});

test("dark flippers are not separated (the Wiki's unquoted warning and kept dark claw); an unsewn item asks nothing", async (t) => {
  for (const piece of [DARK_FLIPPERS, PIRATE_HAT]) {
    const f = actor(t);
    setUp(f, piece);
    await use(f, 14);
    assert.ok(!f.lines.includes(QUESTION), `${piece}: ${f.lines.join(" / ")}`);
    assert.equal(pending(f), null);
    assert.equal(f.inv.getItems()[14].getId(), piece);
    assert.equal(f.inv.getAmount(COINS), 447401);
  }
});
