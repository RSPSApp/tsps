// Run after `yarn build`: node --test tests/getting-ahead-flour-night.test.cjs
//
// The flour on the cattle gate and the night after it, as the public recordings on docs/quests/getting-ahead/README.md
// show them. Real packets, every plugin, the real transcript, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetCloseSub, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");

const GATE = 40427;
const GATE_TILE = [1257, 3686, 0];
const FLOATER = (161 << 16) | 1;
const CHAT = (162 << 16) | 568;
const MESSAGE_BOX = 229, PLAYER_LINE = 217, CLOSED = -1;
const BOX_TEXT = (229 << 16) | 3, BOX_CONTINUE = (229 << 16) | 4;
const NIGHT = "You head off for the night and come back the next day.";
const MORNING = "Looks like the beast tried to get in again. Now to see if the flour plan worked...";
let core, I;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([GATE_TILE], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, at) {
  const f = h.actor(t, { stage: 4, at, items: [I.POT_OF_FLOUR], done: [] });
  f.fades = [];
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (uid === FLOATER) f.fades.push([f.tick, ...(options?.postScripts?.[0]?.args ?? [])]);
    return mount(uid, group, type, options);
  };
  // What the client is told to open in the chat, or to close: a box that is sent and taken away again was never seen.
  f.chat = CLOSED;
  const packets = [[CLOSED, encodeWidgetCloseSub(CHAT)], ...[MESSAGE_BOX, PLAYER_LINE].map((group) => [group, encodeWidgetOpenSub(CHAT, group, 0)])]
    .map(([group, packet]) => [group, Buffer.from(packet)]);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet, ...rest) => {
    const change = packets.find(([, known]) => known.equals(Buffer.from(packet)));
    if (change) f.chat = change[0];
    return send(packet, ...rest);
  };
  return f;
}
/** The interface open in the chat at the end of a tick, as the client was sent it and as the server has it. */
function open(f) {
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), f.chat, "the server and the client agree on the chat");
  return f.chat;
}
/** Runs `count` ticks; what is open in the chat on each. */
function watch(f, count) {
  const seen = [];
  for (let i = 0; i < count; i++) { h.tick(f); seen.push(open(f)); }
  return seen;
}
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const minimap = (f, from) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 6719 && c.tick >= from).map((c) => [c.tick - from, c.args[1]]);
const box = (f, from) => f.calls.filter((c) => c.name === "sendString" && [BOX_TEXT, BOX_CONTINUE].includes(c.args[1]) && c.tick >= from)
  .map((c) => [c.tick - from, c.args[0]]);

async function pour(f) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.POT_OF_FLOUR);
  const [x, y, z] = at(f);
  await h.dispatch(f, { type: "item_on_object", objectId: GATE, x: GATE_TILE[0], y: GATE_TILE[1], itemId: I.POT_OF_FLOUR, slot, widgetId: core.Inventory.INTERFACE_ID });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  // The walk here goes into the gateway itself; the recordings pour from beside it.
  f.player.moveTo(new core.Location(x, y, z));
}

/** Continues to the line before the night; returns the tick the screen starts to fade. */
async function toNight(f) {
  for (let i = 0; i < 6 && !f.fades.length; i++) await h.continueLine(f);
  assert.equal(f.fades.length, 1);
  return f.fades[0][0];
}

// d0223739, normal world 630: use slot 12 at 8451, empty pot in slot 12 at 8454.
for (const full of [false, true]) {
  test(`pouring returns the pot in the selected slot with ${full ? "a full bag" : "an earlier gap"}`, async (t) => {
    const f = actor(t, [1256, 3686, 0]);
    const inventory = f.player.getInventory();
    if (full) {
      for (let slot = 1; slot < inventory.capacity(); slot++) inventory.setItem(slot, new core.Item(I.LOGS, 1));
    } else {
      inventory.resetItems();
    }
    inventory.setItem(12, new core.Item(I.POT_OF_FLOUR, 1));
    await h.dispatch(f, { type: "item_on_object", objectId: 40428, x: 1258, y: 3686,
      itemId: I.POT_OF_FLOUR, slot: 12, widgetId: core.Inventory.INTERFACE_ID });
    h.ticks(f, 6);
    assert.equal(h.stage(f), 8);
    assert.equal(inventory.get(12).getId(), I.POT);
    assert.equal(inventory.get(0).getId(), full ? I.POT_OF_FLOUR : -1);
    assert.equal(inventory.getAmount(I.POT), 1);
  });
}

test("pouring plays the sprinkle with the animation", async (t) => {
  const f = actor(t, [1256, 3686, 0]);
  await pour(f);
  const poured = f.animations.find((a) => a.id === 8837);
  assert.ok(poured);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => [c.tick, ...c.args.slice(0, 3)]), [[poured.tick, 2444, 1, 0]]);
  assert.deepEqual([h.stage(f), f.player.getInventory().getAmount(I.POT), h.shown(f).text], [8, 1, "You pour some flour over the gate."]);
});

for (const start of [[1256, 3686, 0], [1258, 3686, 0]]) {
  test(`the night, poured from ${start[0]}: the box while it fades, the minimap, and the gateway in the morning`, async (t) => {
    const f = actor(t, start);
    await pour(f);
    const from = await toNight(f);
    h.tick(f);
    assert.deepEqual([at(f), h.stage(f)], [start, 8]);
    h.tick(f);
    assert.deepEqual([at(f), h.stage(f)], [GATE_TILE, 10]);
    const facing = f.player.getPositionToFace();
    assert.deepEqual([facing.getX(), facing.getY()], [1257, 3696], "north");
    h.ticks(f, 3);
    assert.deepEqual(minimap(f, from), [[1, 2], [4, 0]]);
    assert.deepEqual(f.fades.map(([tick, ...args]) => [tick - from, ...args]), [[0, 0, 255, 0, 0, 50], [4, 0, 0, 0, 255, 50]]);
    assert.deepEqual(box(f, from), [[0, NIGHT], [0, ""], [4, NIGHT], [4, "Click here to continue"]]);
    assert.equal(h.shown(f).text, NIGHT);
    await h.continueLine(f);
    assert.deepEqual([h.shown(f).who, h.shown(f).text], ["PLAYER", MORNING]);
  });
}

// The seven rsprox.com recordings (d0223739 t8469-8477 is one): the box opens on the tick of the fade (+0), nothing
// closes it, it opens again with its continue line at +4, and only the player's continue closes it, on the tick their
// next line opens.
test("the night's box is open on every tick from the fade to the player's continue", async (t) => {
  const f = actor(t, [1256, 3686, 0]);
  await pour(f);
  assert.equal(open(f), MESSAGE_BOX);
  await h.continueLine(f);
  assert.equal(open(f), PLAYER_LINE);
  await h.continueLine(f);
  assert.deepEqual(f.fades.map(([tick]) => f.tick - tick), [0]);
  const seen = [[open(f), f.player.getPacketSender().isChatboxHeld()]];
  for (let i = 1; i <= 6; i++) { h.tick(f); seen.push([open(f), f.player.getPacketSender().isChatboxHeld()]); }
  const held = [MESSAGE_BOX, true], canContinue = [MESSAGE_BOX, false];
  assert.deepEqual(seen, [held, held, held, held, canContinue, canContinue, canContinue]);
  assert.equal(h.shown(f).text, NIGHT);
  await h.continueLine(f);
  assert.deepEqual([open(f), h.shown(f).text], [PLAYER_LINE, MORNING]);
});

test("neither a continue nor a click on the ground during the night closes the box or ends it early", async (t) => {
  const f = actor(t, [1256, 3686, 0]);
  await pour(f);
  const from = await toNight(f);
  await h.continueLine(f);
  assert.equal(open(f), MESSAGE_BOX);
  await f.connection.dispatch([{ type: "move", x: 1250, y: 3686 }]);
  assert.deepEqual(watch(f, 3), [MESSAGE_BOX, MESSAGE_BOX, MESSAGE_BOX]);
  assert.deepEqual([at(f), h.stage(f), f.fades.map(([tick]) => tick - from)], [GATE_TILE, 10, [0, 4]]);
  assert.equal(h.shown(f).text, NIGHT);
});

test("one who left before the night has it at their next login, with the box open", async (t) => {
  const f = actor(t, [1256, 3686, 0]);
  h.quest().setStage(f.player, 8);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  for (let i = 0; i < 5 && !f.fades.length; i++) h.tick(f);
  assert.deepEqual([f.fades.length, open(f)], [1, MESSAGE_BOX]);
  assert.deepEqual(watch(f, 5), Array(5).fill(MESSAGE_BOX));
  assert.equal(h.stage(f), 10);
});

test("one who teleports away during the night is not brought back, and keeps the trail", async (t) => {
  const f = actor(t, [1256, 3686, 0]);
  await pour(f);
  const from = await toNight(f);
  h.tick(f);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(f, 4);
  assert.deepEqual([at(f), h.stage(f)], [[3222, 3218, 0], 10]);
  assert.deepEqual(minimap(f, from).at(-1), [4, 0]);
});

test("one who dies during the night stays where they fell", async (t) => {
  const f = actor(t, [1256, 3686, 0]);
  await pour(f);
  await toNight(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 2);
  assert.deepEqual(at(f), [1256, 3686, 0]);
});
