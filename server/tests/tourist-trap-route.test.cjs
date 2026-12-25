// Run after `yarn build`: node --test tests/tourist-trap-route.test.cjs
//
// The Tourist Trap between its scenes: what a player who lost something is given again, what the client is told at each
// stage, and what the anvil and the feathers refuse. Real packets, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { h, setup, enter, has, play, train, useOnLoc, useOnItem } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const AL_SHABIM = 4637, MALE_SLAVE = 6232, ANA_BELOW = 6230, BEFORE_SHABIM = [3172, 3026, 0], BY_SLAVE = [3300, 3021, 0];
const AT_ANVIL = [3171, 3047, 0], ANVIL = [2672, [3171, 3048]], QUEST_VARP = 197;
const [SLAVE, ANA, IRENA, WINCH_BARREL, CART] = [2803, 2805, 2807, 2808, 2809];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const said = (f) => f.messages.map(({ text }) => String(text));
const variant = (f, npcId) => h.PM.emitNpcDialogueVariant({ player: f.player, npcId });

async function talk(t, id, at, options, picks) {
  const f = enter(t, { at, ...options });
  await h.talk(f, h.spawn(f, id, [at[0] + 1, at[1], at[2]]));
  return [f, await play(f, picks)];
}

test("a lost Bedabin key and a lost pineapple are both given again by Al Shabim", async (t) => {
  const [key] = await talk(t, AL_SHABIM, BEFORE_SHABIM, { stage: 11 }, ["I've lost the key!"]);
  assert.deepEqual([has(key, "BEDABIN_KEY"), h.stage(key)], [1, 11]);
  const [fruit] = await talk(t, AL_SHABIM, BEFORE_SHABIM, { stage: 16 }, ["I am looking for a pineapple."]);
  assert.deepEqual([has(fruit, "TENTI_PINEAPPLE"), h.stage(fruit)], [1, 16]);
});

test("a lost slave outfit: the slave has another for more desert clothes", async (t) => {
  const none = enter(t, { stage: 12, at: BY_SLAVE });
  assert.equal(variant(none, 4670), "inside-the-camp-talking-to-the-male-slave-after-losing-the-slave-clothes");
  const [f] = await talk(t, MALE_SLAVE, BY_SLAVE, { stage: 12, items: ["DESERT_SHIRT", "DESERT_ROBE", "DESERT_BOOTS"] }, ["Yes, I'll trade."]);
  assert.deepEqual(["SLAVE_SHIRT", "SLAVE_ROBE", "SLAVE_BOOTS", "DESERT_SHIRT"].map((item) => has(f, item)), [1, 1, 1, 0]);
  assert.equal(h.stage(f), 12);
});

/** [stage, what is carried, { slave, ana, irena, winch barrel, wooden cart }]. */
const SHOWN = [
  [5, [], [0, 0, 0, 0, 0]],
  [8, [], [1, 0, 0, 0, 0]],
  [18, [], [1, 0, 0, 0, 0]],
  [19, ["ANA_IN_A_BARREL"], [1, 1, 0, 0, 0]],
  [20, [], [1, 1, 0, 0, 0]],
  [23, [], [1, 1, 0, 1, 0]],
  [24, ["ANA_IN_A_BARREL"], [1, 1, 0, 1, 0]],
  [25, [], [1, 1, 0, 1, 1]],
  [26, ["ANA_IN_A_BARREL"], [1, 1, 0, 1, 0]],
  [30, [], [1, 1, 1, 1, 0]],
];
for (const [stage, items, expected] of SHOWN) {
  test(`logging in at stage ${stage}: the varp, the varbits, and whether Ana stands in the mine`, (t) => {
    const f = enter(t, { stage, items, login: true });
    assert.deepEqual([SLAVE, ANA, IRENA, WINCH_BARREL, CART].map((id) => varbit(f, id)), expected);
    const shown = CacheDefinitions.resolveNpc(ANA_BELOW, { getVarbit: (id) => varbit(f, id), getVarp: () => 0 });
    assert.equal(shown?.id, expected[1] ? undefined : 4629);
    assert.equal(h.stage(f), stage);
    assert.ok(f.calls.some(({ name, args }) => name === "sendConfig" && args[0] === QUEST_VARP && args[1] === stage));
  });
}

test("the anvil and the feathers ask for the levels the Wiki gives, and take nothing below them", async (t) => {
  const f = enter(t, { stage: 13, at: AT_ANVIL, items: ["TECHNICAL_PLANS", "HAMMER", "BRONZE_BAR"] });
  train(f, "SMITHING", 19);
  await useOnLoc(f, "BRONZE_BAR", ...ANVIL);
  h.ticks(f, 3);
  assert.ok(said(f).includes("You need a Smithing level of 20 to make the prototype dart tip."));
  assert.deepEqual([h.shown(f), has(f, "BRONZE_BAR"), h.stage(f)], [null, 1, 13]);

  const g = enter(t, { stage: 14, items: ["PROTOTYPE_DART_TIP"] });
  g.player.getInventory().adds(h.core.ItemIdentifiers.FEATHER, 10);
  train(g, "FLETCHING", 9);
  await useOnItem(g, "FEATHER", "PROTOTYPE_DART_TIP");
  h.ticks(g, 3);
  assert.ok(said(g).includes("You need a Fletching level of 10 to attach the feathers."));
  assert.deepEqual([h.shown(g), has(g, "FEATHER"), has(g, "PROTOTYPE_DART_TIP"), h.stage(g)], [null, 10, 1, 14]);
});

const SECOND_BOX = "Following the plans is tricky, but you persevere.";
/** The feathers used on the tip at Fletching 9 boosted to 10, up to the second box; every roll would succeed. */
async function atSecondBox(t) {
  const f = enter(t, { stage: 14, items: ["PROTOTYPE_DART_TIP"] });
  f.player.getInventory().adds(h.core.ItemIdentifiers.FEATHER, 10);
  train(f, "FLETCHING", 9);
  f.player.getSkillManager().setCurrentLevels(h.core.Skill.FLETCHING, 10, false);
  t.mock.method(Math, "random", () => 0);
  await useOnItem(f, "FEATHER", "PROTOTYPE_DART_TIP");
  await play(f, [], ({ text }) => text === SECOND_BOX);
  assert.equal(h.shown(f)?.text, SECOND_BOX);
  return f;
}
const dartState = (f) => [h.shown(f), has(f, "FEATHER"), has(f, "PROTOTYPE_DART_TIP"), has(f, "PROTOTYPE_DART"), h.stage(f)];
const FLETCHING_REFUSAL = "You need a Fletching level of 10 to attach the feathers.", FEATHERS_FAIL = "You fail to attach the feathers to the dart tip.";

test("a Fletching boost that runs out at the second box ends the dart with the refusal, and spends nothing", async (t) => {
  const f = await atSecondBox(t);
  const fletching = () => f.player.getSkillManager().getCurrentLevel(h.core.Skill.FLETCHING);
  // The harness's tick leaves out the plugins' player process, where a boost decays: a point a minute, 100 ticks.
  for (let i = 0; i <= 101 && fletching() > 9; i++) {
    h.tick(f);
    h.PM.emitPlayerProcess({ player: f.player });
  }
  assert.deepEqual([fletching(), h.shown(f)?.text], [9, SECOND_BOX]);
  await play(f);
  assert.deepEqual([said(f).includes(FLETCHING_REFUSAL), said(f).includes(FEATHERS_FAIL)], [true, false]);
  assert.deepEqual(dartState(f), [null, 10, 1, 0, 14]);
});

test("a dart tip gone at the second box ends the dart, and spends no feathers", async (t) => {
  const f = await atSecondBox(t);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.PROTOTYPE_DART_TIP, 1);
  await play(f);
  assert.equal(said(f).includes(FEATHERS_FAIL), false);
  assert.deepEqual(dartState(f), [null, 10, 0, 0, 14]);
});

test("the same boost still up at the second box makes the dart", async (t) => {
  const f = await atSecondBox(t);
  await play(f);
  assert.deepEqual(dartState(f), [null, 0, 0, 1, 15]);
});

test("failed feathers spend the ten and keep the tip", async (t) => {
  const f = enter(t, { stage: 14, items: ["PROTOTYPE_DART_TIP"] });
  f.player.getInventory().adds(h.core.ItemIdentifiers.FEATHER, 20);
  train(f, "FLETCHING", 10);
  t.mock.method(Math, "random", () => 0.999);
  await useOnItem(f, "FEATHER", "PROTOTYPE_DART_TIP");
  await play(f);
  assert.ok(said(f).includes("You fail to attach the feathers to the dart tip."));
  assert.deepEqual([has(f, "FEATHER"), has(f, "PROTOTYPE_DART_TIP"), has(f, "PROTOTYPE_DART"), h.stage(f)], [10, 1, 0, 14]);
});
