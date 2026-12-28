// Run after `yarn build`: node --test tests/getting-ahead-pickaxe.test.cjs
//
// The pickaxe stuck in the Kebos mine's rocks, as rsprox.net 1692 shows it at t1156-1205 (its twin near Sophanem does the
// same in 331, t17155-17204). Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ROCKS = [1221, 3653, 0];
const BESIDE = [1221, 3655, 0];
let core, I, O;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([ROCKS], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  O = core.ObjectIdentifiers;
});
after(() => h.teardown());

const pickaxes = (f) => f.player.getInventory().getAmount(I.BRONZE_PICKAXE);
const standing = (id) => core.MapObjects.get(id, new core.Location(...ROCKS), null) != null;
const click = (f, id = O.ROCKS_96) => h.clickObject(f, id, ROCKS);
/** The rocks have the pickaxe again; tests share the one map. */
const settle = (f) => { for (let i = 0; i < 60 && !standing(O.ROCKS_96); i++) h.tick(f); };

test("the pickaxe leaves the rocks bare for 49 ticks, with its sound and box", async (t) => {
  const f = h.actor(t, { stage: 12, at: BESIDE, done: [] });
  await click(f);
  assert.equal(pickaxes(f), 1);
  assert.equal(h.shown(f).text, "You take a bronze pickaxe from the rocks.");
  const sound = f.calls.find((c) => c.name === "sendSoundEffect" && c.args[0] === 2733);
  assert.ok(sound);
  assert.deepEqual([standing(O.ROCKS_96), standing(O.ROCKS_97)], [false, true]);
  while (f.tick < sound.tick + 48) h.tick(f);
  assert.equal(standing(O.ROCKS_97), true, "still bare a tick before");
  h.tick(f);
  assert.deepEqual([standing(O.ROCKS_96), standing(O.ROCKS_97)], [true, false]);
});

test("one who lost the pickaxe takes another; one who has it in the pack or bank does not", async (t) => {
  const f = h.actor(t, { stage: 12, at: BESIDE, done: [] });
  await click(f);
  settle(f);
  await click(f);
  assert.deepEqual([pickaxes(f), f.messages.at(-1).text], [1, "You already have a pickaxe."]);
  f.player.getInventory().deleteNumber(I.BRONZE_PICKAXE, 1);
  f.player.getBank(0).add(new core.Item(I.BRONZE_PICKAXE, 1), false);
  await click(f);
  assert.equal(pickaxes(f), 0);
  f.player.getBank(0).deleteNumber(I.BRONZE_PICKAXE, 1);
  await click(f);
  assert.equal(pickaxes(f), 1);
  settle(f);
});

test("a full pack leaves the pickaxe where it is", async (t) => {
  const f = h.actor(t, { stage: 12, at: BESIDE, items: Array(28).fill(I.BONES), done: [] });
  await click(f);
  assert.deepEqual([pickaxes(f), standing(O.ROCKS_96), f.messages.at(-1).text], [0, true, "You don't have enough inventory space."]);
});

test("two players click before either has it: one pickaxe", async (t) => {
  const f = h.actor(t, { stage: 12, at: BESIDE, done: [] });
  const g = h.actor(t, { stage: 12, at: BESIDE, done: [] });
  for (let i = 0; i < 10 && (f.player.busy() || g.player.busy()); i++) { h.tick(f); h.tick(g); }
  for (const { connection } of [f, g]) await connection.dispatch([{ type: "object_option", id: O.ROCKS_96, x: ROCKS[0], y: ROCKS[1], clickType: 1 }]);
  for (let i = 0; i < 15 && !pickaxes(f) && !pickaxes(g); i++) { h.tick(f); h.tick(g); }
  for (let i = 0; i < 6; i++) { h.tick(f); h.tick(g); }
  assert.equal(pickaxes(f) + pickaxes(g), 1);
  settle(f);
});
