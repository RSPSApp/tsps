// Run after `yarn build`: node --test tests/getting-ahead-flour-night.test.cjs
//
// The flour on the cattle gate and the night after it, as the public recordings on docs/quests/getting-ahead/README.md
// show them. Real packets, every plugin, the real transcript, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GATE = 40427;
const GATE_TILE = [1257, 3686, 0];
const FLOATER = (161 << 16) | 1;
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
  return f;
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
