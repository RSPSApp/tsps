// Run after `yarn build`: node --test tests/dragon-slayer-ii-map-puzzle.test.cjs
//
// Dragon Slayer II: the map of Fossil Island is put together with the messages the client sends: a tile dragged onto another
// (widget_drag) and its Rotate-right and Rotate-left (options 1 and 2 of the clicked tile). Real quest plugin, player and cache.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "dragon_slayer_ii";
const GRID = (305 << 16) | 2; // ds2_fossil_map:grid
const FIXED = [4, 17, 18, 20, 30]; // the cache's script 2104 gives these five only a Check
const FREE = Array.from({ length: 36 }, (_, i) => i).filter((i) => !FIXED.includes(i));
// The cache's script 2110 (what the client draws tile by tile): its piece, its angle.
const PIECE = { 0: 6157, 1: 6168, 2: 6159, 3: 6178, 5: 6203, 6: 6173, 7: 6167, 8: 6158, 9: 6169, 10: 6208, 11: 6199, 12: 6204, 13: 6174,
  14: 6183, 15: 6176, 16: 6162, 19: 6179, 21: 6180, 22: 6182, 23: 6175, 24: 6184, 25: 6170, 26: 6209, 27: 6190, 28: 6191, 29: 6216,
  31: 6217, 32: 6198, 33: 6171, 34: 6200, 35: 6211 };
const ANGLE = { 0: 6166, 1: 6172, 2: 6177, 3: 6181, 5: 6197, 6: 6201, 7: 6202, 8: 6160, 9: 6161, 10: 6163, 11: 6164, 12: 6165, 13: 6205,
  14: 6206, 15: 6207, 16: 6185, 19: 6186, 21: 6187, 22: 6188, 23: 6189, 24: 6210, 25: 6212, 26: 6213, 27: 6214, 28: 6215, 29: 6192,
  31: 6193, 32: 6194, 33: 6195, 34: 6196, 35: 6218 };

before(() => h.setup([[3764, 3868]], { definitions: true }));
after(() => h.teardown());

const sent = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1];
const piece = (f, i) => sent(f, PIECE[i]), angle = (f, i) => sent(f, ANGLE[i]);
const drag = (f, from, to, target = GRID) => h.dispatch(f, { type: "widget_drag", sourceWidgetId: GRID, sourceSlot: from, sourceItemId: -1,
  targetWidgetId: target, targetSlot: to, targetItemId: -1 });
const turn = (f, slot, option) => h.dispatch(f, { type: "widget_action", widgetId: GRID, groupId: 305, childId: 2, opId: option, buttonNum: option,
  slot, itemId: -1 });
const open = async (t) => {
  const f = h.actor(t, { stage: 5, at: [3762, 3868, 0], attributes: {
    "dragon-slayer-ii:fossil-map-handed-in": 0xffffff, "dragon-slayer-ii:fossil-map-puzzle-ready": true } });
  f.flags = [];
  const sender = f.player.getPacketSender(), range = sender.sendInterfaceFlagsRange;
  sender.sendInterfaceFlagsRange = function (...args) { f.flags.push(args); return range.apply(this, args); };
  await h.clickObject(f, 29910, [3763, 3868]);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), 305, `the map opens: ${f.messages.at(-1)?.text}`);
  return f;
};

test("the open map lets its tiles be dragged and turned, and shows a piece in every free place", async (t) => {
  const f = await open(t);
  const flags = f.flags.findLast(([uid]) => uid === GRID);
  assert.ok(flags, "the grid's options are enabled");
  assert.deepEqual(flags.slice(1, 3), [0, 35]);
  for (const [bit, what] of [[1, "Rotate-right"], [2, "Rotate-left"], [17, "drag"], [20, "drop"]]) assert.ok(flags[3] & (1 << bit), what);
  assert.deepEqual(FREE.map((i) => piece(f, i)).sort((a, b) => a - b), FREE.map((_, n) => n + 1));
});

test("a drag swaps two free tiles with their turns, and never one of the five fixed", async (t) => {
  const f = await open(t);
  await turn(f, 0, 1);
  const before = [piece(f, 0), angle(f, 0), piece(f, 35), angle(f, 35)];
  await drag(f, 0, 35);
  assert.deepEqual([piece(f, 35), angle(f, 35), piece(f, 0), angle(f, 0)], before);
  for (const [from, to, target] of [[0, 4], [17, 0], [0, 36], [-1, 0], [0, 1, GRID + 1]]) {
    const whole = FREE.map((i) => [piece(f, i), angle(f, i)]);
    await drag(f, from, to, target);
    assert.deepEqual(FREE.map((i) => [piece(f, i), angle(f, i)]), whole, `${from} onto ${to}`);
  }
});

test("Rotate-right turns a tile a quarter on, Rotate-left a quarter back", async (t) => {
  const f = await open(t);
  const at = angle(f, 7);
  await turn(f, 7, 1);
  assert.equal(angle(f, 7), (at + 1) % 4);
  await turn(f, 7, 2);
  await turn(f, 7, 2);
  assert.equal(angle(f, 7), (at + 3) % 4);
});

test("every piece in its place and upright finishes the map", async (t) => {
  const f = await open(t);
  for (const [n, slot] of FREE.entries()) {
    const from = FREE.find((i) => piece(f, i) === n + 1);
    if (from !== slot) await drag(f, from, slot);
  }
  for (const slot of FREE) for (let i = 0; i < 4 && angle(f, slot); i++) await turn(f, slot, 1);
  assert.equal(h.quest().getStage(f.player), 6);
  assert.notEqual(f.player.getInterfaceId(), 305);
});
