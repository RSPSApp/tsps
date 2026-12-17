// Run after `yarn build`: node --test tests/nardah-chatters.test.cjs
// Meskhenet (4751) and Zahra (4752) play their own Wiki talk outside Spirits of the Elid's asking-around stage (#8019).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPCS = { Meskhenet: [4751, [3427, 2900, 0]], Zahra: [4752, [3446, 2900, 0]] };
before(async () => { h.key = "spirits_of_the_elid"; await h.setup([[3425, 2900], [3427, 2900], [3446, 2900]]); });
after(() => h.teardown());

// Habibah (4750) shares the handler; his tile is next to Meskhenet's.
const ALL = { Habibah: [4750, [3425, 2900, 0]], ...NPCS };
const spoken = async (t, name, stage) => {
  const [id, tile] = ALL[name];
  const f = h.actor(t, { stage, at: [tile[0] - 1, tile[1], 0], done: [] });
  const npc = h.spawn(f, id, tile);
  return h.converse(f, () => h.talk(f, npc, 1));
};

for (const name of Object.keys(ALL)) {
  test(`${name} before the quest sends the player to Awusah`, async (t) => {
    const said = await spoken(t, name, 0);
    assert.ok(said.some((line) => line.includes("Awusah the Mayor")), JSON.stringify(said));
    assert.ok(!said.some((line) => line.includes("curse has been lifted")), JSON.stringify(said));
  });
  test(`${name} after the quest talks about the lifted curse, not Awusah`, async (t) => {
    const said = await spoken(t, name, 60);
    assert.ok(said.includes("PLAYER: How's life now the curse has been lifted?"), JSON.stringify(said));
    assert.ok(said.some((line) => line.includes("Much better thanks to you")), JSON.stringify(said));
    assert.ok(!said.some((line) => line.includes("Awusah the Mayor")), JSON.stringify(said));
  });
  for (const stage of [35, 40, 55]) {
    test(`${name} at stage ${stage} plays the asking-around lines after Nirrie and Hallak`, async (t) => {
      const said = await spoken(t, name, stage);
      assert.ok(said.includes("PLAYER: I heard the people of Nardah threw their statue of Elidinis away."), JSON.stringify(said));
      assert.ok(!said.some((line) => line.includes("Awusah has enlisted your help")), JSON.stringify(said));
    });
  }
}

test("Zahra keeps the quest lines while asking around", async (t) => {
  const f = h.actor(t, { stage: 10, at: [3445, 2900, 0], done: [] });
  const npc = h.spawn(f, 4752, [3446, 2900, 0]);
  const said = await h.converse(f, () => h.talk(f, npc, 1));
  assert.ok(said.includes("PLAYER: Hi, I am trying to find the cause of the curse on your town."), JSON.stringify(said));
});
