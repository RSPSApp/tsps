// Run after `yarn build`: node --test tests/akd-riddles.test.cjs
// A Kingdom Divided, Rose's puzzles at the Forthos Ruins and The Legless Faun, against rsprox 243/970867 (ticks 5268-5410
// and 6484-6759).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const RUINS = [1674, 3578, 0], AT_VINES = [1672, 3577, 0], HIDDEN_ROOM = [1671, 3577, 0], AT_PANEL = [1672, 3579, 0];
const VINES = [42444, [1671, 3577]], PANEL = [42445, [1672, 3579]], PILE = 42446;
const PILES = { R: [1678, 3567], O: [1670, 3575], S: [1672, 3571], E: [1680, 3576] };
const PUB = [1774, 3679, 0], ROOF = [1768, 3686, 1], FAUN_PANEL = [42448, [1768, 3686]];
const PILLAR = [42449, [1772, 3680]], BATTLEMENT = [42450, [1772, 3679]];
const STATUES = {
  Hosidius: [1, 42452, [1780, 3677]], Arceuus: [2, 42451, [1777, 3686]], Shayzien: [3, 42455, [1777, 3678]],
  Lovakengj: [4, 42453, [1776, 3682]], "Port Piscarilius": [5, 42454, [1780, 3687]],
};
const STATUE_VARBITS = [12306, 12307, 12308, 12309, 12312];
const AXE = 1351, NOTE_2 = 25806, NOTE_4 = 25808;

before(() => h.setup([[1674, 3578], [1774, 3679]], { definitions: true }));
after(() => h.teardown());

const go = (f, [x, y, z]) => f.player.moveTo(new h.core.Location(x, y, z));
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const click = (f, [id, at]) => h.converse(f, () => h.clickObject(f, id, at));
const holds = (f, id) => f.player.getInventory().getAmount(id);
const varbits = (f) => STATUE_VARBITS.map((id) => f.player.getPacketSender().getVarbit(id));

/** Reads the four piles and returns the code they spell, R then O, S and E. */
async function readPiles(f) {
  let code = "";
  for (const [letter, at] of Object.entries(PILES)) {
    go(f, RUINS);
    const text = (await click(f, [PILE, at])).join(" ");
    const [, digit] = text.match(new RegExp(`There's a tile under the stones\\. It has something inscribed on it:\\s'${letter} - (\\d)'`)) ?? [];
    assert.ok(digit, text);
    code += digit;
  }
  return code;
}

async function enter(f, code) {
  go(f, AT_PANEL);
  await h.clickObject(f, ...PANEL);
  h.ticks(f, 1);
  assert.ok(f.player.getEnteredAmountAction(), "the panel asks for a number");
  return h.converse(f, () => h.dispatch(f, { type: "dialogue_amount", amount: Number(code) }));
}

test("Martin's talk at the ruins moves the quest on", async (t) => {
  const f = h.actor(t, { stage: 42, at: RUINS });
  await h.converse(f, () => h.talk(f, h.spawn(f, 7609, [1673, 3580, 0])), []);
  assert.equal(h.stage(f), 44);
});

test("the vines are chopped with an axe, then squeezed through both ways", async (t) => {
  const f = h.actor(t, { stage: 44, at: AT_VINES });
  await click(f, VINES);
  assert.equal(h.stage(f), 44, "no axe");
  f.player.getInventory().adds(AXE, 1);
  await click(f, VINES);
  h.ticks(f, 6);
  assert.equal(h.stage(f), 46);
  assert.deepEqual(tile(f), AT_VINES);
  await click(f, VINES);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), HIDDEN_ROOM);
  h.quest().setStage(f.player, 52);
  await click(f, VINES);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), AT_VINES, "the player leaves with the second note read");
});

test("the panel opens to the piles' digits only", async (t) => {
  const f = h.actor(t, { stage: 46, at: RUINS });
  const code = await readPiles(f);
  assert.equal(await readPiles(f), code, "the code stays");
  await enter(f, code === "1111" ? "2222" : "1111");
  assert.deepEqual([h.stage(f), holds(f, NOTE_2)], [48, 0]);
  const lines = await enter(f, code);
  assert.deepEqual([h.stage(f), holds(f, NOTE_2)], [50, 1]);
  assert.match(lines.join(), /You unlock the panel and find a note behind it\./);
});

/** Reads the panel's order as city names. */
async function readOrder(f) {
  go(f, ROOF);
  const text = (await click(f, FAUN_PANEL)).join(" ").replaceAll("<br>", " ");
  const [, names] = text.match(/the citizens of (.*) will know the truth\.'/) ?? [];
  assert.ok(names, text);
  return names.split(/, | and /);
}

async function press(f, name) {
  const [, id, at] = STATUES[name];
  go(f, [at[0] + 2, at[1], 0]);
  return (await h.converse(f, () => h.clickObject(f, id, at), ["Press it in."])).join(" ");
}

test("the arrest leaves the shack locked until Rose's final note is read", async (t) => {
  const f = h.actor(t, { stage: 70, at: PUB });
  const journal = () => h.quest().buildJournal(f.player, h.quest()).join(" ").replace(/<[^>]*>/g, "");
  assert.match(journal(), /check the panel upstairs/);
  assert.doesNotMatch(journal(), /press the five statues/);
  const order = await readOrder(f);
  assert.equal(h.stage(f), 72);
  assert.match(journal(), /press the five statues/);
  assert.deepEqual([...order].sort(), Object.keys(STATUES).sort());
  for (const name of order.slice(0, 4)) assert.match(await press(f, name), /You press in the plaque on the statue\.$/);
  assert.deepEqual(varbits(f).slice(0, 4), order.slice(0, 4).map((name) => STATUES[name][0]));
  assert.equal(h.stage(f), 72);
  assert.match(await press(f, order[4]), /you hear a click/);
  assert.equal(h.stage(f), 74);
  go(f, ROOF);
  const lines = await click(f, FAUN_PANEL);
  assert.equal(holds(f, NOTE_4), 1);
  assert.match(lines.join("\n"), /You check the panel and find a note behind it\.[\s\S]*Uh oh\./);
  assert.equal(h.stage(f), 76);
  assert.match(journal(), /read Rose's final note/);
  const slot = f.player.getInventory().getSlotForItemId(NOTE_4);
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, slot, itemId: NOTE_4 });
  assert.equal(h.stage(f), 78);
  assert.match(journal(), /search the shack/);
});

test("recovering the final note does not replay Martin's arrest", async (t) => {
  const f = h.actor(t, { stage: 76, at: ROOF });
  const lines = await click(f, FAUN_PANEL);
  assert.deepEqual([h.stage(f), holds(f, NOTE_4)], [76, 1]);
  assert.doesNotMatch(lines.join(" "), /Uh oh\./);
});

test("a wrong order clears the statues, to be tried again", async (t) => {
  const f = h.actor(t, { stage: 70, at: PUB });
  const order = await readOrder(f);
  for (const name of [...order].reverse()) await press(f, name);
  assert.deepEqual([h.stage(f), varbits(f)], [72, [0, 0, 0, 0, 0]]);
  assert.deepEqual(await readOrder(f), order, "the order stays");
  for (const name of order) await press(f, name);
  assert.equal(h.stage(f), 74);
});

test("the pillar and the battlement lead up and down", async (t) => {
  const f = h.actor(t, { stage: 70, at: [1772, 3679, 0] });
  await click(f, PILLAR);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [1772, 3681, 1]);
  await click(f, BATTLEMENT);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [1772, 3679, 0]);
});
