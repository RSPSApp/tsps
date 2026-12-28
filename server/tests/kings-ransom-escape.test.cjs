// Run after `yarn build`: node --test tests/kings-ransom-escape.test.cjs
// King's Ransom from the statue to the vent and out of the cell (recording local 1003265, t1991-2600, t2944).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, converse, actor, tile, varbit, varbits, has, says, camera, npcsOf, spokenBy, assertRestored, until } = require("./kings-ransom-harness.cjs");

const CELL = [1905, 4278, 0], DOOR = [25876, [1904, 4273]], CLIP = 11682, LOCKPICK = 1523;
const KEEP = [1696, 4263, 0];
const button = (component) => (588 << 16) | component;
const TUMBLER = [20, 21, 22, 23].map(button), UP = button(12), DOWN = button(13), CHECK = button(14);

before(() => h.setup([[2780, 3508], [1904, 4273], [1696, 4262], [2763, 3401], [2779, 3400]]));
after(() => h.teardown());

async function press(f, uid) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: uid, groupId: uid >> 16, childId: uid & 0xffff, buttonNum: 1, slot: -1, itemId: -1 }]);
  h.tick(f);
}

test("the statue: the Sinclairs' trap, Morgan's staff and the cell", async (t) => {
  const f = actor(t, 40, [2781, 3508, 0]);
  await h.clickObject(f, 26073, [2780, 3508]);
  await until(f, () => h.shown(f), 30);
  assert.deepEqual([969, 968].map((id) => npcsOf(f, id).length), [1, 1]);
  assert.ok(f.animations.some((a) => a.id === 6922) && f.animations.some((a) => a.id === 827));
  await converse(f, () => {});
  await until(f, () => tile(f)[0] === CELL[0]);
  h.ticks(f, 3);
  assert.ok(spokenBy(f, "Why I oughta..."));
  assert.deepEqual([tile(f), h.stage(f), npcsOf(f, 4320).length], [CELL, 45, 0]);
  assert.ok(f.animations.some((a) => a.id === 6897), "knocked out");
  assert.ok(camera(f).filter((c) => c.name === "sendCameraMoveTo").length >= 4);
  assertRestored(f);
});

test("Morgan sends the player back from the statue", async (t) => {
  const f = actor(t, 60, [2781, 3508, 0]);
  await h.dispatch(f, { type: "object_option", id: 26073, x: 2780, y: 3508, clickType: 1 });
  await until(f, () => npcsOf(f, 3528).length === 1, 5);
  await until(f, () => tile(f)[0] === CELL[0]);
  assert.deepEqual([tile(f), h.stage(f), npcsOf(f, 3528).length], [CELL, 60, 0]);
  assert.equal(f.player.heldPose, null, "the teleport's last frame ends in the cell");
});

test("Merlin's plan moves the stage on its own line and offers the three goals", async (t) => {
  const f = actor(t, 45, [1905, 4281, 0]);
  const merlin = h.spawn(f, 4341, [1906, 4281, 0]);
  const said = await converse(f, () => h.talk(f, merlin), ["Tell me where King Arthur is.", "What do we do now?", "Reclaim Camelot"]);
  assert.equal(h.stage(f), 50);
  assert.match(said.at(-1), /^MENU\[What do you want to discuss next\?\].*Never mind$/);
});

test("the knights: before the plan, after it, and what their pockets hold", async (t) => {
  const f = actor(t, 45, [1903, 4276, 0]);
  const tristram = () => h.clickObject(f, 25889, [1902, 4276]);
  assert.ok((await converse(f, tristram)).some((l) => l.startsWith("Sir Tristram: It is good to see you again")));
  h.quest().setStage(f.player, 60);
  const said = await converse(f, tristram);
  assert.ok(said.some((l) => l.includes("The knight empties his pockets")));
  assert.deepEqual([has(f, 1203), has(f, 1759), varbit(f, 3918)], [1, 1, 1]);
  assert.ok((await converse(f, tristram)).some((l) => l.includes("I already gave you everything")));
  assert.deepEqual([has(f, 1203), has(f, 1759)], [1, 1]);
});

test("the vent: a hint, then Merlin out over the knights' backs, then the player", async (t) => {
  const f = actor(t, 45, [1904, 4282, 0]);
  const reach = () => h.clickObject(f, 25880, [1904, 4283]);
  assert.ok((await converse(f, reach)).some((l) => l.includes("Maybe I should talk to Merlin about it.")));
  h.quest().setStage(f.player, 50);
  await converse(f, reach);
  h.ticks(f, 14);
  const at = (stage) => f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === 3888 && c.args[1] === stage).tick;
  assert.equal(at(60) - at(55), 3, "t2182-2185");
  assert.deepEqual(varbits(f, 3888).slice(-2), [55, 60]);
  assert.ok(f.calls.some((c) => c.name === "sendInterface" && c.args[0] === 585));
  assertRestored(f);
  await converse(f, reach);
  await until(f, () => tile(f)[0] === 2779);
  assert.deepEqual(tile(f), [2779, 3400, 0]);
});

test("a save from mid-pyramid wakes with Merlin gone", (t) => {
  const f = actor(t, 55, CELL);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 60);
});

test("Telekinetic Grab takes the guard's hair clip through the bars, once", async (t) => {
  const f = actor(t, 60, [1904, 4273, 0], { items: [563, 556] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 60, false).setCurrentLevels(h.core.Skill.MAGIC, 60, false);
  const guard = h.spawn(f, 4332, [1906, 4270, 0]);
  const cast = async () => { await h.dispatch(f, { type: "spell_on_npc", targetIndex: guard.getIndex(), spellWidget: (218 << 16) | 30, spellChild: -1, spellItemId: -1 }); h.ticks(f, 4); };
  await cast();
  assert.deepEqual([has(f, CLIP), has(f, 563), has(f, 556)], [1, 0, 0]);
  assert.ok(f.animations.some((a) => a.id === 723));
});

test("the lock: live's sounds and varbits, a wrong guess, then out into the keep", async (t) => {
  const f = actor(t, 60, [1904, 4273, 0], { items: [CLIP] });
  await h.clickObject(f, ...DOOR);
  assert.ok(f.calls.some((c) => c.name === "sendInterface" && c.args[0] === 588));
  const answer = [3894, 3895, 3896, 3897].map((id) => varbit(f, id));
  assert.ok(answer.every((n) => n >= 0 && n <= 5));
  await press(f, DOWN);
  assert.ok(says(f, "The tumbler can't go any lower."));
  if (answer.some((n) => n > 0)) {
    await press(f, CHECK);
    assert.equal(varbit(f, 3906), 1);
    assert.ok(says(f, "That wasn't the correct combination of tumblers. Try again."));
  }
  for (const [index, target] of answer.entries()) {
    await press(f, TUMBLER[index]);
    assert.equal(varbit(f, 3905), index + 1);
    for (let i = 0; i < target; i++) await press(f, UP);
    assert.equal(varbit(f, 3901 + index) ?? 0, target);
  }
  await press(f, CHECK);
  assert.equal(h.stage(f), 65);
  assert.ok(says(f, "You succeed in unlocking the door."));
  h.ticks(f, 7);
  assert.deepEqual([tile(f), varbit(f, 3894), varbit(f, 3901)], [KEEP, 0, 0]);
  assert.equal(has(f, CLIP), 1, "the clip is kept");
});

test("the door: Merlin first, then a pick, then open for good", async (t) => {
  const early = actor(t, 45, [1904, 4273, 0], { items: [LOCKPICK] });
  await h.clickObject(early, ...DOOR);
  assert.equal(h.shown(early)?.text, "I should speak to Merlin first.");
  const bare = actor(t, 60, [1904, 4273, 0]);
  await h.clickObject(bare, ...DOOR);
  assert.equal(h.shown(bare)?.text, "You need a lockpick of some kind to open this door.");
  const picked = actor(t, 65, [1904, 4273, 0]);
  await h.clickObject(picked, ...DOOR);
  h.ticks(picked, 6);
  assert.ok(says(picked, "The door is already unlocked."));
  assert.deepEqual(tile(picked), KEEP);
});

test("the lock's chart: live's two guesses and their colours, kept when it is opened again", async (t) => {
  const f = actor(t, 60, [1904, 4273, 0], { items: [CLIP] });
  const random = Math.random;
  const answer = [3, 1, 3, 4]; // the recording's (t2450)
  let next = 0;
  Math.random = () => (new Error().stack.includes("Keep.KingsRansom") ? (answer[next++] + 0.5) / 6 : random());
  try { await h.clickObject(f, ...DOOR); } finally { Math.random = random; }
  assert.deepEqual([3894, 3895, 3896, 3897].map((id) => varbit(f, id)), answer);
  const chart = () => f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[0] >> 16 === 588).map((c) => [c.args[0] & 0xffff, c.args[1]]);
  const set = async (index, times, button = UP) => { await press(f, TUMBLER[index]); for (let i = 0; i < times; i++) await press(f, button); };
  await set(1, 1); await set(2, 2); await set(3, 4);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendInterfaceColour").slice(-4).map((c) => c.args[1]), [12611, 12611, 12611, 27974]);
  await press(f, CHECK);
  const first = [[24, 11684], [25, 11685], [26, 11684], [27, 11685]], second = [[28, 11685], [29, 11685], [30, 11683], [31, 11685]];
  assert.deepEqual(chart(), first, "t2509");
  await set(0, 3); await set(2, 1, DOWN);
  await press(f, CHECK);
  assert.deepEqual(chart(), [...first, ...second], "t2543");
  f.calls.length = 0;
  await h.clickObject(f, ...DOOR);
  assert.deepEqual(chart(), [...first, ...second]);
});

test("a logout as Morgan sends them back leaves no Morgan behind", async (t) => {
  const f = actor(t, 60, [2781, 3508, 0]);
  await h.dispatch(f, { type: "object_option", id: 26073, x: 2780, y: 3508, clickType: 1 });
  await until(f, () => npcsOf(f, 3528).length === 1, 5);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(npcsOf(f, 3528).length, 0);
});
