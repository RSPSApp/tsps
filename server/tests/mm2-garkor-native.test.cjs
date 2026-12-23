// Monkey Madness II, the end of chapter II: Kruk's greegree, Awowogei, then Garkor. Run with
// node --test tests/mm2-garkor-native.test.cjs after a build. Talking goes through the real connection and plugins.
const assert = require("node:assert/strict");
const { after, before, mock, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KRUK_GREEGREE = 19525;
const MSPEAK_AMULET = 4021;
const GARKOR = 7158;
const AWOWOGEI = 6812;
const GREEGREE_MADE = 70;
const AWOWOGEI_TOLD_KRUK = 71;
const CHAPTER_II_DONE = 72;

before(async () => {
  h.key = "monkey_madness_ii";
  const world = require("../dist/game/definition/WorldDefinition");
  const read = world.readWorldConfig;
  const config = mock.method(world, "readWorldConfig", (...args) => {
    const current = read(...args);
    return { ...current, plugins: { ...current.plugins, WorldAdmin: false } };
  });
  try {
    await h.setup([[2806, 2761]], { definitions: true });
  } finally {
    config.mock.restore();
  }
});
after(() => h.teardown());

/** A player in Kruk's form with Garkor beside them; `say` talks to an NPC placed there. */
function asKruk(t, stage) {
  const f = h.actor(t, { stage, at: [2805, 2761, 0], done: [], items: [] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(MSPEAK_AMULET, 1));
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(KRUK_GREEGREE, 1));
  const garkor = h.spawn(f, GARKOR, [2806, 2761, 0]);
  return { f, say: (npc = garkor) => h.converse(f, () => h.talk(f, npc)) };
}

test("Garkor hears of the monkeys' plans once Awowogei has told them to Kruk", async (t) => {
  const { f, say } = asKruk(t, GREEGREE_MADE);
  const before = await say();
  assert.ok(before.some((line) => line.includes("we need this information from Awowogei")), before.join("\n"));
  assert.equal(h.stage(f), GREEGREE_MADE);

  const told = await say(h.spawn(f, AWOWOGEI, [2805, 2762, 0]));
  assert.ok(told.some((line) => line.includes("three-way assault")), told.join("\n"));
  assert.equal(h.stage(f), AWOWOGEI_TOLD_KRUK);

  const report = await say();
  assert.ok(report.some((line) => line.includes("The monkeys are planning another attack!")), report.join("\n"));
  assert.equal(h.stage(f), CHAPTER_II_DONE);
});

test("a player past that report keeps their stage and Garkor's next order", async (t) => {
  const { f, say } = asKruk(t, CHAPTER_II_DONE);
  const lines = await say();
  assert.ok(lines.some((line) => line.includes("You must convince the trolls and ogres not to ally with the monkeys.")), lines.join("\n"));
  assert.equal(h.stage(f), CHAPTER_II_DONE);
});
