// Run after `yarn build`: node --test tests/tale-of-the-righteous-crevice.test.cjs
//
// The crevice on Mount Quidamortem, its rope and its menu, as seven public rsprox.com recordings on normal worlds show them
// (44d8e050b28d435994838b4c3f8d6dbf ticks 1299-1309 and 1510-1512; docs/quests/tale-of-the-righteous/README.md has the
// others). Real packets, every plugin; what the player's client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CAVE_MOUTH = 32502, CAVE_ROPE = 31967;
const MOUTH = [1214, 3558], ROPE_FOOT = [1168, 9973];
const NEAR = [1213, 3558], FAR = [1215, 3553];
const CAVE = [1169, 9973], SURFACE = [1214, 3557];
const CLIMB_DOWN = 827, CLIMB_UP = 828;
const ATTACHED = "You attach a rope to the crevice.", QUESTION = "Do you want to enter the crevice?";
const TOLD = 6, FOUND = 7, ROPED = 9;

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([SURFACE, CAVE], { definitions: true });
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const rope = () => h.core.ItemIdentifiers.ROPE;
const ropes = (f) => f.player.getInventory().getAmount(rope());
const climbs = (f) => f.animations.filter(({ id }) => id === CLIMB_DOWN || id === CLIMB_UP);
function actor(t, stage, items = [], tile = NEAR) {
  const f = h.actor(t, { stage, items, at: [...tile, 0], done: ["client_of_kourend"] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.tick(f);
  f.animations.length = 0;
  return f;
}
const click = (f, id, [x, y]) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
/** The box, continued to its menu. */
async function assertAttached(f) {
  assert.deepEqual([h.stage(f), ropes(f), h.shown(f)?.who, h.shown(f)?.text], [ROPED, 0, "ItemStatementDialogue", ATTACHED]);
  await h.dispatch(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });
  assertMenu(f);
}
function assertMenu(f) {
  const menu = f.player.getDialogueManager().getCurrent();
  assert.deepEqual([menu?.getTitle?.(), menu?.getOptions?.()], [QUESTION, ["Yes.", "No."]]);
}
const answer = (f, option) => h.dispatch(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: option });
/** "Yes.": the climb's animation on the answer, the cave on the next tick. */
async function assertEnters(f) {
  await answer(f, 1);
  assert.deepEqual([climbs(f).map(({ id, tick }) => [id, tick]), at(f)[1] < 9000, h.shown(f)], [[[CLIMB_DOWN, f.tick]], true, null]);
  h.tick(f);
  assert.deepEqual(at(f), CAVE);
}

test("a click with a rope in the bag attaches it, and the menu leads in", async (t) => {
  for (const stage of [TOLD, FOUND]) {
    const f = actor(t, stage, [rope()]);
    await click(f, CAVE_MOUTH, MOUTH);
    await assertAttached(f);
    await assertEnters(f);
    assert.ok(f.player.getPrivateArea(), "a visit of their own");
  }
});

test("walking up first is the same", async (t) => {
  const f = actor(t, FOUND, [rope()], FAR);
  await click(f, CAVE_MOUTH, MOUTH);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  await assertAttached(f);
});

test("the rope used on the crevice does the same", async (t) => {
  const f = actor(t, FOUND, [rope()]);
  const slot = f.player.getInventory().getSlotForItemId(rope());
  await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId: rope(), slot, objectId: CAVE_MOUTH, x: MOUTH[0], y: MOUTH[1] });
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  await assertAttached(f);
});

test("without a rope the player only says they need one", async (t) => {
  const f = actor(t, TOLD);
  await click(f, CAVE_MOUTH, MOUTH);
  assert.deepEqual([h.stage(f), h.shown(f)?.text], [FOUND, "This must be the crevice that Duffy mentioned. I'll need a rope to get in."]);
});

test("with the rope on, a click asks first; No and walking off stay outside", async (t) => {
  const f = actor(t, ROPED);
  await click(f, CAVE_MOUTH, MOUTH);
  assertMenu(f);
  await answer(f, 2);
  h.ticks(f, 3);
  assert.deepEqual([at(f), h.shown(f), climbs(f)], [NEAR, null, []]);
  await click(f, CAVE_MOUTH, MOUTH);
  await h.dispatch(f, { type: "move", worldX: 1212, worldY: 3556, modifierFlags: 0 });
  h.ticks(f, 2);
  await answer(f, 1);
  h.ticks(f, 3);
  assert.deepEqual([at(f)[1] < 9000, climbs(f)], [true, []]);
  await click(f, CAVE_MOUTH, MOUTH);
  for (let i = 0; i < 10 && !f.player.getDialogueManager().getCurrent()?.getOptions; i++) h.tick(f);
  await assertEnters(f);
});

test("a teleport, a death or a second answer during the climb moves nobody twice", async (t) => {
  for (const [how, leave] of [
    ["a second answer", (f) => answer(f, 1)],
    ["a teleport", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
    ["a death", (f) => f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false)],
  ]) {
    const f = actor(t, ROPED);
    await click(f, CAVE_MOUTH, MOUTH);
    await answer(f, 1);
    await leave(f);
    h.ticks(f, 3);
    assert.deepEqual([climbs(f).length, at(f)[1] > 9000], [1, how === "a second answer"], how);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, how);
  }
});

test("the rope out: the climb, then the tile south of the crevice", async (t) => {
  const f = actor(t, ROPED);
  await click(f, CAVE_MOUTH, MOUTH);
  await assertEnters(f);
  h.ticks(f, 3);
  f.animations.length = 0;
  await click(f, CAVE_ROPE, ROPE_FOOT);
  for (let i = 0; i < 4 && !climbs(f).length; i++) h.tick(f);
  assert.deepEqual([climbs(f).map(({ id, tick }) => [id, tick]), at(f)], [[[CLIMB_UP, f.tick]], CAVE]);
  h.tick(f);
  assert.deepEqual(at(f), SURFACE);
  h.ticks(f, 2);
  assert.equal(f.player.getPrivateArea(), null);
});
