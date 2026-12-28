// Run after `yarn build`: node --test tests/blood-moon-stew.test.cjs
//
// Stew in the Hallowed Sepulchre hideout kitchen, The Blood Moon Rises' preparations and plain Cooking: the recorded
// lines for each step and each wrong order (rsprox 239/4288: potato on the empty bowl tick 21756, sink 21762, potato
// 21766, meat 21848, stew 21854; refusals 21758, 21764, 21769, 21772, 21851), and the Wiki's Stew and Incomplete stew
// trivia for chicken and meat first, which no recording shows. Real plugins, player, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SINK = { id: 62097, x: 3156, y: 7824 };
const RANGE = { id: 39391, x: 3160, y: 7826 };
const PREPARATIONS = 60;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3156, 7824], [3160, 7826], [3155, 7832]], { definitions: true });
});
after(() => h.teardown());

function cook(t, stage, items) {
  const f = h.actor(t, { at: [3158, 7826, 1], stage, done: [] });
  const { Skill } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.COOKING, 99, false).setCurrentLevels(Skill.COOKING, 99, false);
  for (const name of items) f.player.getInventory().adds(h.core.ItemIdentifiers[name], 1);
  h.tick(f);
  return f;
}

const slot = (f, name) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === h.core.ItemIdentifiers[name]);
const has = (f, name) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[name]);
const lines = (f) => f.messages.map((m) => m.text);

async function use(f, a, b) {
  const I = h.core.ItemIdentifiers;
  const from = f.messages.length;
  await h.dispatch(f, { type: "inventory_use_on", slot: slot(f, a), itemId: I[a], target: { kind: "inventory", slot: slot(f, b), id: I[b] } });
  h.ticks(f, 3);
  return lines(f).slice(from);
}

/** An item used on a kitchen loc; any make menu is answered with its first item. */
async function useOn(f, a, loc) {
  const from = f.messages.length;
  await h.dispatch(f, { type: "inventory_use_on", slot: slot(f, a), itemId: h.core.ItemIdentifiers[a], target: { kind: "loc", id: loc.id, x: loc.x, y: loc.y } });
  for (let i = 0; i < 20; i++) {
    const menu = f.player.getCreationMenu?.();
    if (menu) {
      f.player.getPacketSender().closeCreationMenu();
      const cooked = h.core.ItemIdentifiers.COOKED_MEAT;
      menu.execute(menu.getItems().includes(cooked) ? cooked : menu.getItems()[0], 1);
    }
    h.tick(f);
  }
  return lines(f).slice(from);
}

for (const [label, stage] of [["plain Cooking", 0], ["the preparations", PREPARATIONS]]) {
  test(`${label}: the bowl is filled, the potato and meat cut in and the stew cooked, with the recorded lines`, async (t) => {
    t.mock.method(Math, "random", () => 0);
    const f = cook(t, stage, ["BOWL", "POTATO", "RAW_IMPALER_MEAT"]);
    assert.deepEqual(await useOn(f, "BOWL", SINK), ["You fill the bowl from the sink."]);
    assert.deepEqual(await use(f, "BOWL_OF_WATER", "POTATO"), ["You cut up the potato and put it into the bowl."]);
    assert.equal(has(f, "INCOMPLETE_STEW"), 1);
    assert.deepEqual(await useOn(f, "RAW_IMPALER_MEAT", RANGE), ["You cook a piece of meat."]);
    assert.deepEqual(await use(f, "INCOMPLETE_STEW", "COOKED_MEAT"), ["You cut up the meat and put it into the stew."]);
    assert.equal(has(f, "UNCOOKED_STEW"), 1);
    assert.deepEqual(await useOn(f, "UNCOOKED_STEW", RANGE), ["You cook some stew."]);
    assert.equal(has(f, "STEW"), 1);
  });
}

test("chicken in the stew and meat first say the Wiki's lines", async (t) => {
  const f = cook(t, 0, ["BOWL_OF_WATER", "BOWL_OF_WATER", "POTATO", "COOKED_CHICKEN", "COOKED_MEAT"]);
  assert.deepEqual(await use(f, "BOWL_OF_WATER", "POTATO"), ["You cut up the potato and put it into the bowl."]);
  assert.deepEqual(await use(f, "INCOMPLETE_STEW", "COOKED_CHICKEN"), ["You cut up the chicken and put it into the stew."]);
  assert.equal(has(f, "UNCOOKED_STEW"), 1);
  assert.deepEqual(await use(f, "BOWL_OF_WATER", "COOKED_MEAT"), ["You cut up the meat and put it into the bowl."]);
  assert.deepEqual([has(f, "BOWL_OF_WATER"), has(f, "COOKED_MEAT"), has(f, "UNCOOKED_STEW")], [0, 0, 1]);
});

test("a potato on an empty bowl wants water first", async (t) => {
  const f = cook(t, 0, ["BOWL", "POTATO"]);
  assert.deepEqual(await use(f, "BOWL", "POTATO"), ["I need some water before I can start making stew."]);
  assert.deepEqual(await use(f, "POTATO", "BOWL"), ["I need some water before I can start making stew."]);
  assert.equal(has(f, "BOWL"), 1);
});

test("the preparations refuse the stew's wrong orders with the recorded lines", async (t) => {
  const f = cook(t, PREPARATIONS, ["BOWL", "BOWL_OF_WATER", "INCOMPLETE_STEW", "UNCOOKED_STEW", "RAW_IMPALER_MEAT", "AMITIRE_LEAVES"]);
  for (const other of ["BOWL", "BOWL_OF_WATER", "INCOMPLETE_STEW"]) {
    assert.deepEqual(await use(f, other, "RAW_IMPALER_MEAT"), ["You need to precook the meat."], other);
    assert.deepEqual(await use(f, "RAW_IMPALER_MEAT", other), ["You need to precook the meat."], other);
  }
  assert.deepEqual(await use(f, "AMITIRE_LEAVES", "INCOMPLETE_STEW"), ["You need to finish the stew first."]);
  assert.deepEqual(await use(f, "AMITIRE_LEAVES", "UNCOOKED_STEW"), ["You need to cook the stew first."]);
  assert.deepEqual([has(f, "INCOMPLETE_STEW"), has(f, "UNCOOKED_STEW"), has(f, "AMITIRE_LEAVES")], [1, 1, 1]);
});

/** Every item box shown until the talk closes, as [item, text]; each menu is answered from `picks`. */
async function itemBoxes(f, picks = []) {
  const boxes = [];
  for (let idle = 0, i = 0; i < 200 && idle < 6; i++) {
    const box = f.player.getDialogueManager().getCurrent?.();
    if (typeof box?.getItemId === "function") boxes.push([box.getItemId(), box.getText()]);
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who !== "menu") await h.continueLine(f);
    else if (picks.length) await h.choose(f, picks.shift());
    else break;
  }
  return boxes;
}

test("the stew's giving, Efaritay's coins and her marks each come in an item box (rsprox 239/4288 ticks 21865, 21955 and 22013)", async (t) => {
  const I = h.core.ItemIdentifiers, id = h.core.NpcIdentifiers.SAFALAAN_HALLOW_12;
  const f = cook(t, PREPARATIONS, ["AMITIRE_STEW"]);
  const safalaan = h.spawn(f, id, [3158, 7827, 1]);
  await h.dispatch(f, { type: "inventory_use_on", slot: slot(f, "AMITIRE_STEW"), itemId: I.AMITIRE_STEW, target: { kind: "npc", id: safalaan.getIndex() } });
  assert.deepEqual(await itemBoxes(f), [
    [I.AMITIRE_STEW, "You give the stew to Safalaan."],
    [I.HALLOWED_MARKS, "Efaritay shows you some old coins."],
    [I.HALLOWED_MARKS, "Efaritay gives you the hallowed marks."],
  ]);
});

test("the hideout cupboard shows the potato it gives in an item box (rsprox 239/4288 tick 21741)", async (t) => {
  const { MapObjects, Location, ObjectDefinition, ItemIdentifiers: I } = h.core;
  const f = cook(t, PREPARATIONS, []);
  f.player.moveTo(new Location(3156, 7832, 1));
  h.tick(f);
  const cupboard = MapObjects.getObjectsAt(new Location(3155, 7832, 1), null)
    .find((object) => ObjectDefinition.forPlayer(object.getId(), f.player)?.getName() === "Cupboard");
  await h.clickObject(f, cupboard.getId(), [3155, 7832]);
  assert.deepEqual(await itemBoxes(f, ["Potato."]), [[I.POTATO, "You take a potato from the cupboard."]]);
  assert.equal(has(f, "POTATO"), 1);
});
