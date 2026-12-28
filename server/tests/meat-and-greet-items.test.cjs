// Run after `yarn build`: node --test tests/meat-and-greet-items.test.cjs
// Emelio's kebabs: given at their box if there is room for them then, taken only if still there, and replaced only when gone for good.
// Ours, from the Wiki's variants: no public recording shows a kebab lost or a full pack.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, TALKS, begin, answer, progress, closed, partners, EMELIO, VINCENS, TEST_KEBAB, KEBAB, FILLER } = require("./helpers/meat-and-greet-talks.cjs");

before(setup);
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().add(new h.core.Item(FILLER, 1), false); };
/** The answer that goes on with the quest. */
const PICKS = ["I think so.", "I think that's perfect!", "Sounds good to me."];
const next = (f) => answer(f, h.shown(f)?.text.split("|").find((option) => PICKS.includes(option)));
/** Plays on until `isBox` is what the next click brings up. */
async function beforeBox(t, talk, text) {
  const count = await begin(talk);
  let steps = 0;
  for (; steps < 60 && !h.shown(count)?.text.startsWith(text); steps++) await next(count);
  assert.ok(h.shown(count)?.text.startsWith(text), `never: ${text}`);
  count.leave();
  const f = await begin(talk);
  t.after(() => f.leave());
  for (let i = 0; i < steps - 1; i++) await next(f);
  return f;
}

const HAND_OUTS = {
  "the test kebab": ["Emelio, the recipe found", "Emelio gives you a kebab.", TEST_KEBAB, 1],
  "the test kebab again": ["Emelio, the test kebab lost", "Emelio gives you a kebab.", TEST_KEBAB, 1],
  "the two kebabs": ["Emelio, the test passed", "Emelio gives you some kebabs.", KEBAB, 2],
  "both kebabs again": ["Emelio, both kebabs lost", "Emelio gives you some kebabs.", KEBAB, 2],
  "one of them again": ["Emelio, one kebab lost", "Emelio gives you a kebab.", KEBAB, 2],
  "the last one again": ["Emelio, the last kebab lost", "Emelio gives you a kebab.", KEBAB, 1],
};
for (const [name, [talk, box, item, held]] of Object.entries(HAND_OUTS)) {
  test(`given at its box, once: ${name}`, async (t) => {
    const f = await beforeBox(t, TALKS[talk], box);
    fill(f, held - amount(f, item)); // just enough room
    await next(f);
    assert.ok(h.shown(f).text.startsWith(box));
    assert.equal(amount(f, item), held);
    await next(f);
    h.ticks(f, 4);
    assert.equal(amount(f, item), held);
  });
  test(`a pack filled before the box gets nothing and moves nothing on: ${name}`, async (t) => {
    const f = await beforeBox(t, TALKS[talk], box);
    fill(f);
    const was = progress(f);
    await next(f);
    h.ticks(f, 6);
    closed(f);
    assert.deepEqual({ ...progress(f), stage: 0 }, { ...was, stage: 0 });
    assert.ok(progress(f).stage < 14 || was.stage >= 14, "not on to Lelia without them");
  });
}

for (const [name, [talk, box, item, held]] of Object.entries(HAND_OUTS)) {
  test(`turned up again before the box: no box, and nothing moves on: ${name}`, async (t) => {
    const f = await beforeBox(t, TALKS[talk], box);
    for (let i = amount(f, item); i < held; i++) f.player.getInventory().add(at(item), false);
    const was = progress(f), said = f.said.length;
    await next(f);
    h.ticks(f, 6);
    closed(f);
    assert.deepEqual(progress(f), was);
    assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
  });
}

function at(id, amount = 1) { return new h.core.Item(id, amount); }
/** A real death with four dearer items and the kebab carried: the kebab goes to the grave. */
function dieWith(f, id, count) {
  const { ItemIdentifiers: I } = h.core, pack = f.player.getInventory();
  while (amount(f, id) < count) pack.add(at(id), false);
  for (const dear of [I.ABYSSAL_WHIP, I.DRAGON_CHAINBODY, I.RUNE_PLATEBODY, I.RUNE_PLATELEGS]) pack.add(at(dear), false);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 20 && (amount(f, id) || f.player.isDyingReturn()); i++) h.tick(f);
  assert.equal(amount(f, id), 0, "it does not come back with the player");
  h.ticks(f, 6);
  assert.equal(stored(f, "grave", id), count);
}
function stored(f, place, id) {
  const held = { player: f.player, grave: null, office: [] };
  h.PM.emitCustomEvent("gravestones:state", held);
  return (place === "grave" ? held.grave?.items ?? [] : held.office).filter((item) => item?.id === id).reduce((sum, item) => sum + item.amount, 0);
}
/** The grave's 15 minutes go by. */
function expire(f, id, count) {
  h.PM.emitCustomEvent("agent:advance-time", { player: f.player, ms: 16 * 60_000, handledBy: [] });
  assert.deepEqual([stored(f, "grave", id), stored(f, "office", id)], [0, count]);
}
async function backToEmelio(f) {
  f.player.moveTo(new h.core.Location(1754, 3075, 0));
  h.ticks(f, 2);
  await h.talk(f, partners.get(EMELIO));
}
/** Where a kebab can still be the player's, besides the pack. */
const ELSEWHERE = {
  "in the bank": (f, id, count) => f.player.getBank(0).add(at(id, count), false),
  "in the grave": dieWith,
  "at Death's Office": (f, id, count) => { dieWith(f, id, count); expire(f, id, count); },
  "on the ground": (f, id, count) => {
    const ground = h.PM.createApi("MeatAndGreetItems").getItemOnGroundManager();
    for (let i = 0; i < count; i++) ground.registerLocation(f.player, at(id), new h.core.Location(3222, 3218 + i, 0));
  },
};
for (const [place, put] of Object.entries(ELSEWHERE)) for (const [name, talk, item, count, reply] of [
  ["the test kebab", "Emelio, the test kebab lost", TEST_KEBAB, 1, /^Not yet\./],
  ["both kebabs", "Emelio, both kebabs lost", KEBAB, 2, /^Not yet\./],
  ["the last kebab", "Emelio, the last kebab lost", KEBAB, 1, /^I have, but I need to go back/],
]) test(`${place}, it is not lost and not given again: ${name}`, async (t) => {
  const f = await begin({ ...TALKS[talk], start: async () => {} });
  t.after(() => f.leave());
  put(f, item, count);
  await backToEmelio(f);
  for (let i = 0; i < 20 && h.shown(f); i++) await next(f);
  assert.ok(f.said.some(({ who, text }) => who === "PLAYER" && reply.test(text)), JSON.stringify(f.said.map(({ text }) => text)));
  assert.equal(amount(f, item), 0);
});

test("one of the two in the bank and one lost: one is given", async (t) => {
  const f = await begin({ ...TALKS["Emelio, both kebabs lost"], before: (g) => ELSEWHERE["in the bank"](g, KEBAB, 1) });
  t.after(() => f.leave());
  for (let i = 0; i < 20 && h.shown(f); i++) await next(f);
  assert.ok(f.said.some(({ text }) => text === "I lost one."));
  assert.equal(amount(f, KEBAB), 1);
});

const HAND_INS = {
  "the test kebab at the taste test": ["Renata, the test kebab", "This is brilliant!", TEST_KEBAB],
  "the kebab used on Vincens": ["Vincens, the test kebab used on them", "This is brilliant!", TEST_KEBAB],
  "Lelia's kebab": ["Lelia, first", "Lelia eats the kebab.", KEBAB],
};
for (const [name, [talk, box, item]] of Object.entries(HAND_INS)) {
  test(`gone before its box, nothing is eaten and nothing moves on: ${name}`, async (t) => {
    const f = await beforeBox(t, TALKS[talk], box);
    f.player.getInventory().deleteNumber(item, 2);
    const was = progress(f), bites = f.animations.length;
    await next(f);
    h.ticks(f, 6);
    closed(f);
    assert.deepEqual(progress(f), was);
    assert.equal(f.animations.length, bites);
  });
  test(`still held, one is eaten: ${name}`, async (t) => {
    const f = await beforeBox(t, TALKS[talk], box), had = amount(f, item);
    await next(f);
    assert.ok(h.shown(f).text.startsWith(box));
    assert.equal(amount(f, item), had - 1);
  });
}

test("the last kebab gone at Lelia's menu: no advert", async (t) => {
  const f = await begin(TALKS["Lelia, ready"]);
  t.after(() => f.leave());
  while (h.shown(f)?.text !== "Right, get to it then.") await next(f);
  f.player.getInventory().deleteNumber(KEBAB, 1);
  const was = progress(f);
  await next(f);
  h.ticks(f, 8);
  closed(f);
  assert.deepEqual(progress(f), was);
  assert.equal(f.player.getLocation().getY(), 9484);
});

test("Lelia, with the minotaur alive: the whole talk once, then the short one", async (t) => {
  const heard = async (f) => { const from = f.said.length; await h.converse(f, () => h.talk(f, partners.get(13806)), ["I need to prepare first."]); return f.said.slice(from).map(({ text }) => text); };
  const f = await begin({ ...TALKS["Lelia, out of the arena"], start: async () => {} });
  t.after(() => f.leave());
  const first = await heard(f), again = await heard(f);
  assert.equal(first[0], "That minotaur tried to kill me!");
  assert.deepEqual(again, ["Ready to go back in? If you don't deal with that minotaur, no one will want to buy those kebabs of yours.",
    "I think so.|I need to prepare first.", "I need to prepare first.", "Well make it quick."]);
  assert.equal(progress(f).back, true);
});

for (const slots of [[0, 3], [3, 0]]) test(`the test kebab clicked is the one eaten: slot ${slots[1]} of ${slots}`, async (t) => {
  const [other, clicked] = slots;
  const f = await begin({ ...TALKS["Vincens, the test kebab used on them"], items: [TEST_KEBAB, FILLER, FILLER, TEST_KEBAB], start: async () => {} });
  t.after(() => f.leave());
  const slot = (n) => f.player.getInventory().getItems()[n]?.getId() ?? -1;
  await h.dispatch(f, { type: "item_on_npc", targetIndex: partners.get(VINCENS).getIndex(), itemId: TEST_KEBAB, slot: clicked, widgetId: 149 << 16 });
  for (let i = 0; i < 20 && !h.shown(f)?.text.startsWith("This is brilliant!"); i++) await next(f);
  assert.match(h.shown(f).text, /^This is brilliant!/);
  assert.deepEqual([slot(other), slot(clicked)], [TEST_KEBAB, -1]);
});

test("the test kebab clicked is gone from its slot by the taste test: the other is not taken for it", async (t) => {
  const f = await begin({ ...TALKS["Vincens, the test kebab used on them"], items: [TEST_KEBAB, FILLER, FILLER, TEST_KEBAB], start: async () => {} });
  t.after(() => f.leave());
  await h.dispatch(f, { type: "item_on_npc", targetIndex: partners.get(VINCENS).getIndex(), itemId: TEST_KEBAB, slot: 3, widgetId: 149 << 16 });
  f.player.getInventory().deleteAtSlot(3, 1);
  const was = progress(f);
  for (let i = 0; i < 20 && (h.shown(f) || i < 4); i++) await next(f);
  assert.deepEqual(progress(f), was);
});
