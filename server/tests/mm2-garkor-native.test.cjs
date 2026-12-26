// Monkey Madness II, what Awowogei and Garkor are told at the end of chapters II and III. Run with
// node --test tests/mm2-garkor-native.test.cjs after a build. Talking goes through the real connection and plugins.
const assert = require("node:assert/strict");
const { after, before, mock, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KRUK_GREEGREE = 19525;
const MSPEAK_AMULET = 4021;
const GARKOR = 7158;
const AWOWOGEI_THRONE = 4771; // Awowogei is the throne object
const THRONE_TILE = [2802, 2765];
const GREEGREE_MADE = 70;
const AWOWOGEI_TOLD_KRUK = 71;
const CHAPTER_II_DONE = 72;
const GARKOR_AFTER_LAB = 105;
const PLANS_FAILED_TOLD = 110;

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

/** A player in Kruk's form, or wearing another greegree, with Garkor beside them; `say` talks to Garkor, `king` to the throne. */
function asKruk(t, stage, greegree = KRUK_GREEGREE) {
  const f = h.actor(t, { stage, at: [2805, 2761, 0], done: [], items: [] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(MSPEAK_AMULET, 1));
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(greegree, 1));
  const garkor = h.spawn(f, GARKOR, [2806, 2761, 0]);
  return {
    f,
    say: (picks = []) => h.converse(f, () => h.talk(f, garkor), picks),
    king: (picks = []) => h.converse(f, () => h.clickObject(f, AWOWOGEI_THRONE, THRONE_TILE), picks),
  };
}

test("Garkor hears of the monkeys' plans once Awowogei has told them to Kruk", async (t) => {
  const { f, say, king } = asKruk(t, GREEGREE_MADE);
  const before = await say();
  assert.ok(before.some((line) => line.includes("we need this information from Awowogei")), before.join("\n"));
  assert.equal(h.stage(f), GREEGREE_MADE);

  const told = await king();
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

test("Awowogei hears that his plans failed from Kruk, not from another monkey", async (t) => {
  const NINJA_GREEGREE = h.core.ItemIdentifiers.NINJA_MONKEY_GREEGREE;
  const { f, king } = asKruk(t, GARKOR_AFTER_LAB, NINJA_GREEGREE);
  const lines = await king(["Any idea where I can find Glough?"]);
  assert.ok(lines.some((line) => line.includes("What do you want? I'm very busy right now.")), lines.join("\n"));
  assert.equal(h.stage(f), GARKOR_AFTER_LAB);

  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(KRUK_GREEGREE, 1));
  const report = await king();
  assert.ok(report.some((line) => line.includes("I'm afraid I have bad news.")), report.join("\n"));
  assert.equal(h.stage(f), PLANS_FAILED_TOLD);
});
