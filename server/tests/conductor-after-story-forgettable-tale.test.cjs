// Run after `yarn build`: node --test tests/conductor-after-story-forgettable-tale.test.cjs
//
// The dwarf's story (forget_quest 70) sends the player to the cart conductor (80) and from there to a company director,
// with no word to Commander Veldaban in between (rsprox 921059 ticks 14886-15100; 911712 the same).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CONDUCTOR = 2392;
const STAGE = 822;
const STORY_HEARD = 10;
const EAVESDROPPED = 14;

before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[2924, 10165]]);
});
after(() => h.teardown());

test("the conductor hears about the closed tunnel straight after the dwarf's story", async (t) => {
  const f = h.actor(t, { at: [2923, 10165, 0], stage: STORY_HEARD, done: [] });
  const conductor = h.spawn(f, CONDUCTOR, [2924, 10165, 0]);
  const said = await h.converse(f, () => h.talk(f, conductor), ["Ask about closed off tunnel."]);
  assert.ok(said.some((line) => /Perhaps you have an influential friend/.test(line)), JSON.stringify(said));
  assert.equal(f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === STAGE)?.args[1], 80);
});

// rsprox 921059: 105 as the meeting begins (tick 15428) and 110 after the player's closing line (15556); 911712 the same.
test("the stage after the meeting is overheard is 105 while the scene plays and 110 once it has ended", async (t) => {
  const f = h.actor(t, { at: [1861, 4955, 1], stage: 13, done: [], attributes: { "quest.forgettable_tale.puzzle": 2 } });
  const sent = () => f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === STAGE)?.args[1];
  const cart = new h.core.GameObject(8924, new h.core.Location(1861, 4955, 1), 10, 0, null);
  const said = await h.converse(f, async () => {
    h.PM.emitObjectInteraction({ player: f.player, objectId: 8924, object: cart, location: { x: 1861, y: 4955, z: 1 }, clickType: 1, handled: false });
    for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
    assert.equal(h.stage(f), EAVESDROPPED);
    assert.equal(sent(), 105, "the scene begins");
  });
  assert.ok(said.some((line) => /Pesky human, huh/.test(line)), JSON.stringify(said));
  h.ticks(f, 2);
  assert.equal(sent(), 110, "the scene is over");
  assert.deepEqual([...new Set(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === STAGE).map((c) => c.args[1]).filter((v) => v >= 105))], [105, 110], "105 as it begins, 110 only once, after the closing line");
});

test("a save at the meeting's stage without the scene played keeps the old 105", () => {
  const player = { getAttribute: () => undefined };
  assert.equal(h.quest().varbitValue(EAVESDROPPED, player), 105);
  assert.equal(h.quest().varbitValue(EAVESDROPPED, { getAttribute: () => true }), 110);
});
