// Run after `npx tsc --build`: node --test tests/fremennik-exiles-lost-seal.test.cjs
// The Fremennik Exiles: Brundt in the woods replaces a lost Seal of Passage, which the exile needs for Lunar Isle and can't
// get in the longhall. Real plugins, cache, Player, packets and dialogue.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SEAL = 9083;
const WOODS = [2705, 3633, 0];
const BRUNDT = 9266;
const OPTION = "Ask about a Seal of Passage.";
const BRIEFED = 40;
const COMPONENTS = 50;
const QUESTIONS = ["Where can I find a Fremennik Shield?", "Where can I get Lunar Glass?", "How do I make the Polishing Rock?", "How do I make V's Sigil?"];

before(async () => {
  await h.setup([[2705, 3633], [2658, 3670]]);
  h.key = "the_fremennik_exiles";
});
after(() => h.teardown());

const seals = (f) => f.player.getInventory().getAmount(SEAL);

/** In the woods during the shield hunt, talking to Brundt until his menu. */
async function asked(t, { stage = COMPONENTS, keep = () => {} } = {}) {
  const f = h.actor(t, { at: WOODS, stage, done: ["the_fremennik_isles", "lunar_diplomacy", "mountain_daughter"] });
  assert.equal(h.stage(f), stage);
  keep(f.player);
  await talkAgain(f);
  return f;
}
async function talkAgain(f) {
  const brundt = f.brundt ??= h.spawn(f, BRUNDT, [2705, 3634, 0]);
  await h.talk(f, brundt);
  for (let i = 0; i < 40 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu");
}
const options = (f) => h.shown(f).text.split("|");
async function lines(f) {
  const said = [];
  for (let i = 0; i < 20 && h.shown(f); i++) { said.push(h.shown(f).text); await h.continueLine(f); }
  return said;
}

for (const stage of [BRIEFED, COMPONENTS]) {
  test(`a lost seal is replaced once (stage ${stage})`, async (t) => {
    const f = await asked(t, { stage });
    assert.deepEqual(options(f), [OPTION, ...QUESTIONS.slice(0, 3), "More..."]);
    await h.choose(f, OPTION);
    assert.deepEqual(await lines(f), ["Hi there.", "Yes?", "I lost my Seal of Passage!",
      "Then you had better take a replacement and be less careless in future."]);
    assert.equal(seals(f), 1);
    assert.equal(h.stage(f), stage);
    await talkAgain(f);
    assert.deepEqual(options(f), [...QUESTIONS, "Goodbye."]);
  });
}

test("no room for another: he says so and gives nothing, and his other questions stay reachable", async (t) => {
  const f = await asked(t, { keep: (player) => { while (player.getInventory().getFreeSlots() > 0) player.getInventory().add(new h.core.Item(1265, 1), false); } });
  await h.choose(f, OPTION);
  assert.deepEqual(await lines(f), ["Hi there.", "Yes?", "I lost my Seal of Passage!", "So you want another one?",
    "Well... I would if I had space to carry one.", "Oh dear..."]);
  assert.equal(seals(f), 0);
  await talkAgain(f);
  await h.choose(f, "More...");
  assert.deepEqual(options(f), [QUESTIONS[3], "Goodbye."]);
});

const KEPT = {
  "in the inventory": (player) => player.getInventory().add(new h.core.Item(SEAL, 1), false),
  worn: (player) => player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(SEAL, 1)),
  "in the bank": (player) => player.getBank(0).add(new h.core.Item(SEAL, 1), false),
  "in a grave": (player) => player.setAttribute("gravestones:grave", { x: 3200, y: 3200, z: 0, items: [{ id: SEAL, amount: 1 }], fee: 0, ticks: 1500 }),
  "with Death": (player) => player.setAttribute("gravestones:office", [{ id: SEAL, amount: 1, fee: 0 }]),
  "in another bank tab": (player) => player.getBank(4).add(new h.core.Item(SEAL, 1), false),
  "kept by an item retrieval service": (player) => player.setAttribute("zulrah:retrieval", { items: [{ id: SEAL, amount: 1 }], paid: false }),
};
for (const [where, keep] of Object.entries(KEPT)) {
  test(`a seal ${where} isn't lost: his menu is the recorded one`, async (t) => {
    const f = await asked(t, { keep });
    assert.deepEqual(options(f), [...QUESTIONS, "Goodbye."]);
  });
}

test("a bank placeholder is not a seal: the replacement is offered and given once", async (t) => {
  const f = await asked(t, { keep: (player) => player.getBank(0).setItem(0, new h.core.Item(SEAL, 0)) });
  assert.equal(options(f)[0], OPTION);
  await h.choose(f, OPTION);
  await lines(f);
  assert.equal(seals(f), 1);
  await talkAgain(f);
  assert.deepEqual(options(f), [...QUESTIONS, "Goodbye."]);
});

// The longhall's Brundt (Lunar Diplomacy) asks the same question: his replacement goes to a player who lost the seal, not
// one who still has it banked or kept (Wiki, Seal of Passage: "if they do not have one banked").
const LONGHALL_BRUNDT = 8048;
const LUNAR_SEAL_STAGE = 20;
async function longhall(t, keep) {
  h.key = "lunar_diplomacy";
  const f = h.actor(t, { at: [2658, 3670, 0], stage: LUNAR_SEAL_STAGE, done: ["the_fremennik_isles", "mountain_daughter"] });
  h.key = "the_fremennik_exiles";
  keep(f.player);
  const brundt = h.spawn(f, LONGHALL_BRUNDT, [2658, 3671, 0]);
  await h.talk(f, brundt);
  for (let i = 0; i < 40 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu");
  await h.choose(f, OPTION);
  await lines(f);
  return f;
}
test("the longhall replaces a lost seal", async (t) => {
  const f = await longhall(t, () => {});
  assert.equal(seals(f), 1);
});
for (const where of ["in the bank", "in a grave", "with Death", "in another bank tab", "kept by an item retrieval service"]) {
  test(`the longhall gives no second seal when it is ${where}`, async (t) => {
    const f = await longhall(t, KEPT[where]);
    assert.equal(seals(f), 0, "none given");
  });
}
test("the longhall replaces a seal that is only a bank placeholder", async (t) => {
  const f = await longhall(t, (player) => player.getBank(0).setItem(0, new h.core.Item(SEAL, 0)));
  assert.equal(seals(f), 1);
});
