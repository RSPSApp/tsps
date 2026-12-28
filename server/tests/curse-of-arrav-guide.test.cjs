// Run after `yarn build`: node --test tests/curse-of-arrav-guide.test.cjs
//
// The Curse of Arrav as Quest Helper leads it: after each thing done, the "coa" varbit (11479) is the stage whose
// step comes next (TheCurseOfArrav.java, loadSteps), and that step's target answers. Up to 42 the varbit is as recorded
// (rsprox local capture 2026-12-25). Every plugin, the real map and real packets; the golem's death is the one event emitted.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COA = 11479, LEVER_NORTH = 11481, LEVER_SOUTH = 11482, TILES_OFF = 11483;
const DONE = ["defender_of_varrock", "troll_romance"];
const GATE = 50537;
const JAR_OIL = 30312, JAR_BERRIES = 30313, JAR_FULL = 30314, DWELLBERRIES = 2126, RING_OF_LIFE = 2570;

before(async () => {
  h.key = "curse_of_arrav";
  await h.setup([[3850, 4578], [3892, 4714], [3740, 4700], [3505, 3037], [2807, 3859], [2811, 10266], [2757, 10258], [2850, 3871], [3341, 3516], [3560, 4552], [3590, 4568]],
    { definitions: true });
});
after(h.teardown);

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const stand = (f, x, y) => { f.player.moveTo(new h.core.Location(x, y, 0)); h.ticks(f, 2); };
const actor = (t, stage, at, items = [], attributes = {}) => h.actor(t, { stage, at, items, attributes, done: DONE });
const npcAt = (id, x, y) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === id && Math.abs(npc.getLocation().getX() - x) < 4 && Math.abs(npc.getLocation().getY() - y) < 4);

/** Clicks a loc, plays out what is said and waits for the move. */
async function click(f, id, at, picks = []) {
  const said = await h.converse(f, () => h.clickObject(f, id, at), picks);
  h.ticks(f, 10);
  return said;
}
/** Uses one carried item on another. */
async function use(f, item, on) {
  const inventory = f.player.getInventory();
  await h.converse(f, () => h.dispatch(f, { type: "inventory_use_on", slot: inventory.getSlotForItemId(item), itemId: item,
    target: { kind: "inventory", slot: inventory.getSlotForItemId(on), itemId: on } }));
}

test("the mastaba: levers, golem, shelves, mural and jar", async (t) => {
  const f = actor(t, 4, [3850, 4578, 0], [DWELLBERRIES, DWELLBERRIES, DWELLBERRIES, RING_OF_LIFE]);
  assert.equal(varbit(f, COA), 6, "the keys and the levers");
  stand(f, 3875, 4555);
  await click(f, 50350, [3875, 4554]);
  stand(f, 3880, 4584);
  await click(f, 50353, [3880, 4585]);
  stand(f, 3893, 4553);
  await click(f, 50204, [3894, 4553], ["Yes."]);
  assert.deepEqual([varbit(f, LEVER_SOUTH), varbit(f, COA)], [2, 6], "one lever");
  stand(f, 3893, 4598);
  await click(f, 50203, [3894, 4598], ["Yes."]);
  assert.deepEqual([varbit(f, LEVER_NORTH), varbit(f, COA), h.stage(f)], [2, 10, 8], "both levers: the doors and the golem");

  stand(f, 3886, 4597);
  await click(f, 50211, [3885, 4597]);
  assert.ok(where(f)[0] < 3885 && where(f)[0] >= 3856, `in the golem's room, at ${where(f)}`);
  const golem = npcAt(14125, 3861, 4595);
  assert.ok(golem, "the golem guard stands there");
  h.PM.emitNpcDeath({ npc: golem, npcId: 14125, killer: f.player });
  assert.equal(varbit(f, COA), 12, "down the stairs");

  stand(f, 3861, 4595);
  assert.equal(varbit(f, TILES_OFF), 0);
  await click(f, 55785, [3858, 4595]);
  assert.deepEqual([varbit(f, TILES_OFF), varbit(f, COA)], [0, 14], "the player's own copy, its tiles on: over them to the lever");
  const copy = f.player.getPrivateArea(), lever = copy.sourceTile(3735, 4719, 0);
  f.player.moveTo(copy.sourceTile(3735, 4718, 0));
  h.ticks(f, 2);
  await click(f, 55784, [lever.getX(), lever.getY()]);
  assert.deepEqual(where(f), [3863, 4719, 0]);
  assert.deepEqual([varbit(f, TILES_OFF), varbit(f, COA)], [1, 14], "this copy's tiles are off: straight to the shelves");
  stand(f, 3855, 4722);
  await click(f, 55796, [3853, 4722]);
  assert.deepEqual([has(f, JAR_OIL), varbit(f, COA)], [1, 14], "the mural next");
  stand(f, 3852, 4688);
  await click(f, 55790, [3852, 4687]);
  assert.deepEqual([varbit(f, COA), h.stage(f)], [16, 14], "the dwellberries and the ring");
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([varbit(f, COA), varbit(f, TILES_OFF)], [16, 1], "and a login keeps it");

  await use(f, DWELLBERRIES, JAR_OIL);
  assert.deepEqual([has(f, JAR_BERRIES), varbit(f, COA)], [1, 16]);
  await use(f, RING_OF_LIFE, JAR_BERRIES);
  assert.deepEqual([has(f, JAR_FULL), varbit(f, COA)], [1, 18], "back to Elias");
});

test("every part of a mural answers", async (t) => {
  for (const [id, at, from, line] of [
    [55788, [3856, 4692], [3855, 4692], /Mahjarrat facing off/], [55789, [3856, 4690], [3855, 4690], /Mahjarrat facing off/],
    [55791, [3853, 4687], [3853, 4688], /three dwellberries and a ring of life/], [55792, [3851, 4687], [3851, 4688], /three dwellberries and a ring of life/],
    [55794, [3848, 4690], [3849, 4690], /placing a heart/], [55795, [3848, 4692], [3849, 4692], /placing a heart/],
  ]) {
    const f = actor(t, 14, [...from, 0]);
    await click(f, id, at);
    assert.match(f.messages.map((message) => message.text).join(" "), line, String(id));
  }
});

test("the fort: Elias, the tunnel, Arrav, the tapestry, and out again on foot", async (t) => {
  const f = actor(t, 16, [3505, 3036, 0], [JAR_FULL]);
  assert.equal(varbit(f, COA), 18);
  const elias = npcAt(14123, 3505, 3037);
  await h.converse(f, () => h.talk(f, elias), ["Alright. I'll be back once I've explored this fort."]);
  assert.deepEqual([varbit(f, COA), h.stage(f)], [20, 18], "to the tunnel");
  stand(f, 2807, 3859);
  await click(f, 50583, [2808, 3860]);
  const inTunnels = (x, y) => { const tile = f.player.getPrivateArea()?.sourceTile(x, y, 0); return tile && [tile.getX(), tile.getY(), 0]; };
  assert.deepEqual([where(f), varbit(f, COA)], [inTunnels(2757, 10259), 22], "at the first of the rubble, in a copy of the player's own");
  // The mining is in curse-of-arrav-tunnels.test.cjs; here it is all cleared.
  h.quest().setStage(f.player, 29);
  assert.equal(varbit(f, COA), 30);
  stand(f, ...inTunnels(2811, 10266));
  await click(f, 50508, inTunnels(2811, 10267));
  assert.deepEqual([where(f), varbit(f, COA)], [[2856, 3868, 0], 32], "Arrav");
  await h.converse(f, () => h.talk(f, npcAt(12105, 2856, 3871)));
  h.ticks(f, 3);
  assert.equal(varbit(f, COA), 34, "the tapestry");
  stand(f, 2858, 3870);
  await click(f, 50514, [2859, 3870]);
  assert.deepEqual(where(f), [2859, 3870, 0]);
  await click(f, 50516, [2861, 3865]);
  assert.deepEqual([has(f, 30310), has(f, 30311), varbit(f, COA)], [1, 1, 36], "the plans to Elias");

  stand(f, 2856, 3870);
  await click(f, 50509, [2854, 3868]);
  assert.deepEqual(where(f), inTunnels(2811, 10266), "down to the cellar");
  for (let i = 0; i < 12 && f.player.getPrivateArea(); i++) await click(f, 50585, inTunnels(2755, 10258));
  assert.deepEqual(where(f), [2807, 3859, 0], "through the tunnel to the mountain");

  const out = actor(t, 34, [3505, 3036, 0], [30310, 30311, JAR_FULL]);
  // The talk goes on over the views of the base, with the chatbox closed for six ticks before and after them.
  await h.converse(out, () => h.talk(out, elias));
  for (let i = 0; i < 4 && h.stage(out) < 42; i++) await h.converse(out, () => h.ticks(out, 3));
  assert.deepEqual([varbit(out, COA), h.stage(out)], [42, 42], "Elias departs for the base");
  assert.deepEqual([npcAt(14124, 3341, 3516) != null, varbit(out, 9658)], [true, 6], "and waits there");
});

test("the heist: from Elias at the base to the pedestal", async (t) => {
  const f = actor(t, 42, [3341, 3515, 0], [30311, JAR_FULL]);
  const elias = npcAt(14124, 3341, 3516);
  await h.converse(f, () => h.talk(f, elias), ["Ready when you are."]);
  assert.equal(varbit(f, COA), 44, "into the base, to the inner door");
  stand(f, 3575, 4604);
  await click(f, 50152, [3576, 4604]);
  assert.deepEqual([varbit(f, COA), h.stage(f)], [46, 46], "past the inner door, to the sewer");
  stand(f, 3604, 4603);
  await click(f, GATE, [3605, 4603]);
  f.player.getEquipment().setItem(h.core.Equipment.FEET_SLOT, new h.core.Item(7159, 1)); // insulated boots
  await click(f, 50523, [3609, 4598]);
  stand(f, 3740, 4573);
  await click(f, 50525, [3741, 4573]);
  assert.deepEqual([where(f), varbit(f, COA)], [[3607, 4579, 0], 48], "by the storage room's gate and the vault's doors");
  t.mock.method(Math, "random", () => 0); // the chest's lock gives
  await click(f, GATE, [3609, 4572]);
  await click(f, 50530, [3609, 4565]);
  assert.equal(has(f, 30316), 1, "the code key");
  await click(f, GATE, [3609, 4572]);
  assert.deepEqual([where(f), varbit(f, COA)], [[3609, 4572, 0], 50]);

  // MetalDoorSolver.java: the key is read first, from the message box (229), then the doors are clicked.
  const read = async () => {
    await h.dispatch(f, { type: "inventory_action", itemId: 30316, slot: f.player.getInventory().getSlotForItemId(30316), widgetId: 149 << 16, option: "Read", optionIndex: 1 });
    for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
    const text = h.shown(f)?.text;
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
    await h.continueLine(f);
    return text;
  };
  const code = await read();
  assert.match(code ?? "", /^It reads [A-I]{4}\.$/);
  assert.equal(await read(), code, "the same code every time");

  await click(f, 50517, [3612, 4582]);
  const { COMPONENT, GROUP, doorCode } = require("../plugins/quests/coa/VaultPanel.CurseOfArrav")._test;
  const press = (component) => f.connection.dispatch([{ type: "widget_action", widgetId: (GROUP << 16) | component, groupId: GROUP, childId: component, slot: -1, buttonNum: 1 }]);
  let dial = 0;
  for (const digit of doorCode(/ ([A-I]{4})\./.exec(code)[1])) {
    for (; dial !== digit; dial = (dial + 1) % 10) await press(COMPONENT.UP);
    await press(COMPONENT.ENTER);
  }
  h.ticks(f, 2);
  assert.deepEqual([varbit(f, COA), h.stage(f)], [52, 48], "the doors are open");
  await click(f, 50517, [3612, 4582]);
  assert.equal(where(f)[0], 3613, "the grapple");
  f.player.getEquipment().setItem(h.core.Equipment.AMMUNITION_SLOT, new h.core.Item(9419, 1));
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(9185, 1));
  await click(f, 50542, [3615, 4582]);
  h.ticks(f, 6);
  assert.deepEqual([where(f)[0], varbit(f, COA)], [3621, 52], "the pedestal");
});

test("each saved stage logs in on the guide's next step", async (t) => {
  const f = actor(t, 0, [3505, 3036, 0]);
  for (const [stage, coa] of [[0, 0], [2, 4], [4, 6], [6, 6], [8, 10], [10, 12], [12, 14], [14, 14], [16, 18], [18, 20], [20, 30], [30, 32], [32, 34],
    [34, 36], [38, 38], [42, 42], [44, 44], [46, 46], [47, 50], [48, 52], [50, 52], [52, 56], [53, 54], [54, 56], [56, 58], [58, 60]]) {
    h.quest().setStage(f.player, stage);
    f.player.getPacketSender().sendVarbit(COA, 1);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual([varbit(f, COA), h.stage(f)], [coa, stage]);
  }
});
