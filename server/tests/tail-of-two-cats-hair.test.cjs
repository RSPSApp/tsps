// Run after `yarn build`: node --test tests/tail-of-two-cats-hair.test.cjs
// Unferth's hair grows as A Tail of Two Cats goes on (varbit 1032): rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16767,
// t16788, t17880; f9b30c6f79494ebc8a358e863230864c t944 and 91ccd60ef3f64047adcb3029131b470a (complete), revision 243.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, REGIONS, actor, talkTo, varbit } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup(REGIONS));
after(() => h.teardown());
const HAIR = 1032, CHORES = "quest.a_tail_of_two_cats.chores", CUT = 8 << 6;
const back = (f) => h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });

test("it grows with the quest's stages, and shows the same after a login", (t) => {
  for (const [stage, hair, attributes = {}] of [[0, 0], [1, 0], [1, 1, { "quest.a_tail_of_two_cats.flags": 1 }], [2, 2], [3, 2], [4, 2], [5, 3], [6, 3],
    [10, 4], [20, 8, { [CHORES]: CUT }], [70, 8, { [CHORES]: CUT }]]) {
    const f = actor(t, stage, { attributes });
    assert.equal(varbit(f, HAIR), hair, `stage ${stage}`);
    f.player.getPacketSender().sendVarbit(HAIR, 0);
    back(f);
    assert.equal(varbit(f, HAIR), hair, `stage ${stage} after a login`);
  }
});

test("it has grown as Hild asks for the runes, and nothing of it is saved", async (t) => {
  const f = actor(t, 1, { amulet: ITEM.AMULET });
  await talkTo(f, NPC.HILD, "Ah... good! He could be anywhere though!");
  assert.equal(varbit(f, HAIR), 0);
  await h.continueLine(f);
  assert.equal(varbit(f, HAIR), 1);
  assert.equal(f.player.getAttribute(CHORES) ?? 0, 0);
});
