// Run after `yarn build`: node --test tests/quest-plants-grow-online.test.cjs
//
// Two quests have a plant to wait for: Unferth's potatoes (A Tail of Two Cats) and the Kelda hops (Forgettable Tale...).
// Live tells a player who is still playing that they have grown: "Perhaps I should have a look and see if Unferth's
// potatoes have grown..." (rsprox f9b30c6f tick 2777, and the cat's "Well done, that's all the chores finished!" a tick
// later), "Perhaps I should take a look and see if my Kelda hops have grown..." with varbit 823 to 8 (rsprox 3038ef54
// tick 4328, f0da29f3 tick 13167). Real plugins, seeds planted by packet, the clock moved 600 ms a tick. No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const UNFERTH_PATCH = [2919, 3563], BY_UNFERTH_PATCH = [2920, 3563, 0], KELDA_PATCH = [2853, 10203], BY_KELDA_PATCH = [2852, 10203, 0];
const POTATO_LINE = "Perhaps I should have a look and see if Unferth's potatoes have grown...";
const HOPS_LINE = "Perhaps I should take a look and see if my Kelda hops have grown...";
const CHORES_LINE = "Well done, that's all the chores finished!";
const TIDY_GARDEN = 1033, FARMING = 823, CHORES = 10, CHORES_DONE = 20;
const POTATO_TICKS = 2000; // 20 minutes
const HOP_TICKS = [1500, 2000]; // four of the player's growth ticks: 15 to 20 minutes
/** Unferth's chores as saved: the bed, the fire, the table and his hair done, the garden at `garden`. */
const chores = (garden, bed = 1) => bed | (2 << 1) | (4 << 3) | (8 << 6) | (garden << 10);

let I;
before(async () => {
  await h.setup([BY_UNFERTH_PATCH, BY_KELDA_PATCH]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

/** Ticks with the clock: 600 ms each. */
function clockOf(t) {
  const now = Date.now;
  const start = now();
  let at = start;
  t.mock.method(Date, "now", () => at);
  return (f, ticks) => { for (let i = 0; i < ticks; i++) { at += 600; h.tick(f); } };
}
function comesBack(f) {
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const heard = (f, line) => f.messages.filter((message) => message.text === line).length;
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId?.() === id);

async function plant(f, seed, objectId, [x, y]) {
  await h.dispatch(f, { type: "item_on_object", itemId: seed, slot: slotOf(f, seed), widgetId: 149 << 16, objectId, x, y });
  h.ticks(f, 5);
}
function gardener(t, { garden = 3, bed = 1, at = BY_UNFERTH_PATCH, attributes = {} } = {}) {
  h.key = "a_tail_of_two_cats";
  const f = h.actor(t, { stage: CHORES, at, done: ["gertrudes_cat", "ictlharins_little_helper"], items: [I.SEED_DIBBER],
    attributes: { "quest.a_tail_of_two_cats.chores": chores(garden, bed), ...attributes } });
  f.player.getInventory().add(new h.core.Item(I.POTATO_SEED, 4), false);
  return f;
}
async function plantPotatoes(f) {
  await plant(f, I.POTATO_SEED, 9399, UNFERTH_PATCH);
  assert.equal(varbit(f, TIDY_GARDEN), 4, "planted");
}
async function plantHops(t) {
  h.key = "forgettable_tale";
  const f = h.actor(t, { stage: 5, at: BY_KELDA_PATCH, done: ["the_giant_dwarf"].filter((key) => h.quest(key)), items: [I.SEED_DIBBER],
    attributes: { "quest.forgettable_tale.farming": 3 } });
  f.player.getInventory().add(new h.core.Item(I.KELDA_SEED, 4), false);
  await plant(f, I.KELDA_SEED, 8877, KELDA_PATCH);
  assert.equal(varbit(f, FARMING), 4, "planted");
  return f;
}

test("the potatoes grow while the player stays online, and the news of the chores comes a tick later", async (t) => {
  const run = clockOf(t);
  const f = gardener(t);
  await plantPotatoes(f);
  run(f, POTATO_TICKS - 20);
  assert.deepEqual([varbit(f, TIDY_GARDEN), heard(f, POTATO_LINE), h.stage(f)], [4, 0, CHORES], "not yet");
  for (let i = 0; i < 60 && !heard(f, POTATO_LINE); i++) run(f, 1);
  assert.deepEqual([varbit(f, TIDY_GARDEN), heard(f, POTATO_LINE), h.stage(f)], [8, 1, CHORES], "grown, and said once");
  run(f, 1);
  assert.deepEqual([h.stage(f), heard(f, CHORES_LINE)], [CHORES_DONE, 1], "the last chore");
  run(f, 50);
  assert.equal(heard(f, POTATO_LINE), 1, "once only");
});

test("with a chore still to do the potatoes only say they have grown", async (t) => {
  const run = clockOf(t);
  const f = gardener(t, { bed: 0 });
  await plantPotatoes(f);
  run(f, POTATO_TICKS + 40);
  assert.deepEqual([varbit(f, TIDY_GARDEN), heard(f, POTATO_LINE), heard(f, CHORES_LINE), h.stage(f)], [8, 1, 0, CHORES]);
  assert.equal(h.shown(f), null, "no talk opens by itself");
});

test("the news of the chores waits for a talk to end", async (t) => {
  const run = clockOf(t);
  const f = gardener(t);
  await plantPotatoes(f);
  run(f, POTATO_TICKS - 20);
  const unferth = h.spawn(f, h.core.NpcIdentifiers.UNFERTH, [BY_UNFERTH_PATCH[0] + 1, BY_UNFERTH_PATCH[1], 0]);
  await h.talk(f, unferth);
  const line = h.shown(f);
  assert.ok(line, "talking");
  run(f, 60);
  assert.deepEqual([heard(f, POTATO_LINE), h.shown(f), h.stage(f)], [1, line, CHORES], "the talk is still open");
  f.player.getPacketSender().sendInterfaceRemoval();
  run(f, 3);
  assert.deepEqual([h.stage(f), heard(f, CHORES_LINE)], [CHORES_DONE, 1]);
});

test("a player who comes back has the time that is left, and one who left as they grew has the chores done", (t) => {
  const run = clockOf(t);
  const patch = "quest.a_tail_of_two_cats.patch";
  const f = gardener(t, { garden: 4, attributes: { [patch]: Date.now() + 100 * 600 } });
  comesBack(f);
  run(f, 90);
  assert.equal(varbit(f, TIDY_GARDEN), 4, "not yet");
  run(f, 20);
  assert.deepEqual([varbit(f, TIDY_GARDEN), heard(f, POTATO_LINE), h.stage(f)], [8, 1, CHORES_DONE]);

  const left = gardener(t, { garden: 8 });
  comesBack(left);
  assert.equal(h.stage(left), CHORES_DONE);
});

test("the Kelda hops grow while the player stays online, whatever else cancels the player's tasks", async (t) => {
  const run = clockOf(t);
  const f = await plantHops(t);
  run(f, 100);
  h.core.TaskManager.cancelTasks(f.player);
  h.core.TaskManager.cancelTasks(f.player.getIndex());
  run(f, HOP_TICKS[0] - 120);
  assert.deepEqual([varbit(f, FARMING) < 8, heard(f, HOPS_LINE)], [true, 0], "not yet");
  run(f, HOP_TICKS[1] - HOP_TICKS[0] + 40);
  assert.deepEqual([varbit(f, FARMING), heard(f, HOPS_LINE)], [8, 1], "grown, and said once");
});

test("a player who comes back to growing hops hears of them too", (t) => {
  const run = clockOf(t);
  h.key = "forgettable_tale";
  const f = h.actor(t, { stage: 6, at: BY_KELDA_PATCH, done: [],
    attributes: { "quest.forgettable_tale.farming": 4, "quest.forgettable_tale.plant-time": Date.now() - (HOP_TICKS[0] - 100) * 600 } });
  comesBack(f);
  run(f, 90);
  assert.deepEqual([varbit(f, FARMING) < 8, heard(f, HOPS_LINE)], [true, 0], "not yet");
  run(f, HOP_TICKS[1] - HOP_TICKS[0] + 20);
  assert.deepEqual([varbit(f, FARMING), heard(f, HOPS_LINE)], [8, 1]);
});

// Normal world 551 rev 243, f9b30c6f79494ebc8a358e863230864c, ticks 1015–1040.
async function useGardenItem(f, itemId) {
  await h.dispatch(f, { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16,
    objectId: 9399, x: 2919, y: 3562 });
}
function gardenSounds(f, sound) {
  return f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === sound).map(c => c.tick);
}

test("Unferth's rake works in four-tick steps and the full bag still gets Farming XP", async t => {
  const f = gardener(t, { garden: 0, at: [2920, 3562, 0] });
  const inv = f.player.getInventory();
  inv.adds(I.RAKE, 1);
  for (let i = 0; i < 23; i++) inv.adds(I.SPADE, 1);
  assert.equal(inv.getFreeSlots(), 2);
  const xp = t.mock.method(f.player.getSkillManager(), "addExperience", () => {});
  await useGardenItem(f, I.RAKE);
  const start = f.tick;
  for (let i = 0; i < 3; i++) {
    assert.equal(varbit(f, TIDY_GARDEN), i);
    h.ticks(f, 3);
    assert.equal(varbit(f, TIDY_GARDEN), i);
    h.tick(f);
    assert.equal(inv.getAmount(I.WEEDS), Math.min(2, i + 1));
  }
  assert.equal(varbit(f, TIDY_GARDEN), 3);
  assert.deepEqual(xp.mock.calls.map(c => c.arguments.slice(0, 2)), Array(3).fill([h.core.Skill.FARMING, 4]));
  assert.deepEqual(gardenSounds(f, 2442), [start, start + 4, start + 8]);
  assert.deepEqual(f.animations.filter(a => a.id === 2273).map(a => a.tick), gardenSounds(f, 2442));
});

test("Unferth's rake stops after losing the tool and resumes from the completed weed", async t => {
  const f = gardener(t, { garden: 0, at: [2920, 3562, 0] });
  const inv = f.player.getInventory();
  inv.adds(I.RAKE, 1);
  await useGardenItem(f, I.RAKE);
  h.ticks(f, 4);
  inv.deleteNumber(I.RAKE, 1);
  h.ticks(f, 9);
  assert.equal(varbit(f, TIDY_GARDEN), 1);
  inv.adds(I.RAKE, 1);
  await useGardenItem(f, I.RAKE);
  h.ticks(f, 8);
  assert.equal(varbit(f, TIDY_GARDEN), 3);
  assert.equal(inv.getAmount(I.WEEDS), 3);
});

test("Unferth's four potato seeds leave on the swing and the patch and spam line follow three ticks later", async t => {
  const f = gardener(t, { at: [2920, 3562, 0] });
  comesBack(f);
  assert.equal(varbit(f, TIDY_GARDEN), 3);
  await useGardenItem(f, I.POTATO_SEED);
  const start = f.tick;
  assert.equal(slotOf(f, I.POTATO_SEED), -1);
  assert.deepEqual(gardenSounds(f, 2432), [start]);
  assert.ok(f.animations.some(a => a.tick === start && a.id === 2291));
  h.ticks(f, 2);
  assert.equal(varbit(f, TIDY_GARDEN), 3);
  h.tick(f);
  assert.equal(varbit(f, TIDY_GARDEN), 4);
  assert.deepEqual(f.messages.filter(m => m.text.includes("You plant")), [
    { tick: start + 3, text: "You plant 4 potato seeds in Unferth's patch.", type: h.core.ChatType.SPAM },
  ]);
});

test("Unferth's garden cannot charge a second set of seeds during the planting animation", async t => {
  const f = gardener(t, { at: [2920, 3562, 0] });
  const inv = f.player.getInventory();
  inv.adds(I.POTATO_SEED, 4);
  await useGardenItem(f, I.POTATO_SEED);
  await useGardenItem(f, I.POTATO_SEED);
  h.ticks(f, 5);
  assert.equal(inv.getAmount(I.POTATO_SEED), 4);
  assert.equal(gardenSounds(f, 2432).length, 1);
  assert.equal(varbit(f, TIDY_GARDEN), 4);
  assert.equal(heard(f, "You plant 4 potato seeds in Unferth's patch."), 1);
});

test("Unferth's rake yields to a replacement animation during the XP award", async t => {
  const f = gardener(t, { garden: 0, at: [2920, 3562, 0] });
  f.player.getInventory().adds(I.RAKE, 1);
  const replacement = h.core.Animation.DEFAULT_RESET_ANIMATION;
  t.mock.method(f.player.getSkillManager(), "addExperience", () => f.player.performAnimation(replacement));
  await useGardenItem(f, I.RAKE);
  h.ticks(f, 12);
  assert.equal(varbit(f, TIDY_GARDEN), 1);
  assert.equal(gardenSounds(f, 2442).length, 1);
  assert.ok(f.player.isLastAppliedAnimation(replacement));
});
