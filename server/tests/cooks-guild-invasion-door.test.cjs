const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

/** The Cooks' Guild door in the invaded Varrock, which is Varrock's map 704 east and 1472 north. */
const DOOR = 24958, X = 3847, Y = 4915;
const CHEFS_HAT = 1949;
const INVASION_STAGE = 38;

before(() => h.setup([[X, Y]]));
after(() => h.teardown());

async function open(t, from, { cooking = 99, hat = true } = {}) {
  const { core } = h;
  h.key = "defender_of_varrock";
  const f = h.actor(t, { at: [X, from, 0], stage: INVASION_STAGE });
  const { player } = f;
  player.getSkillManager().setMaxLevels(core.Skill.COOKING, cooking, false).setCurrentLevel(core.Skill.COOKING, cooking, false);
  if (hat) player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(CHEFS_HAT, 1));
  h.ticks(f, 1);
  await f.connection.dispatch([{ type: "object_option", id: DOOR, x: X, y: Y, clickType: 1 }]);
  h.ticks(f, 10);
  return { at: [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], line: h.shown(f)?.text ?? null };
}

test("someone who may enter walks in", async (t) => assert.deepEqual((await open(t, Y)).at, [X, Y + 1, 0]));
test("anyone walks out", async (t) => assert.deepEqual((await open(t, Y + 1, { cooking: 1, hat: false })).at, [X, Y, 0]));
test("the door's rule is the one in Varrock", async (t) => {
  const f = await open(t, Y, { cooking: 99, hat: false });
  assert.deepEqual(f.at, [X, Y, 0]);
  assert.match(f.line, /chef's hat/);
});
