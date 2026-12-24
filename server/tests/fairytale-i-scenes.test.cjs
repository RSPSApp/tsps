// Run after `yarn build`: node --test tests/fairytale-i-scenes.test.cjs
//
// The quest's three timed scenes (the Nature Spirit's blessing, Malignius's mushroom, the squeeze into the grove) let go
// of a player who is moved away or dies in them, or whose tasks another system cancels. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, OUTSIDE_GROVE, GROVE_WALL, GROVE_WALL_LOC, NATURE_ITEMS, setup, enter, npc, play, owned, worldTicks } = require("./fairytale-i-harness.cjs");

const LUMBRIDGE = [3222, 3218, 0];
const BLESSING_ITEMS = ["SECATEURS", "RAW_CAVE_EEL", "EDIBLE_SEAWEED", "OYSTER"];

before(setup);
after(h.teardown);

const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const held = (f, item) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[item]);
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();
const WAYS_OUT = {
  "moved away": (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)),
  dead: (f) => f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false),
};

/** Up to the continue past "Then let us begin...". */
async function blessing(t) {
  const f = enter(t, { stage: 60, place: "spirit", amulet: true, items: BLESSING_ITEMS, attributes: { [NATURE_ITEMS]: "18,19,20" } });
  await h.talk(f, npc(f, "NATURE_SPIRIT", "spirit"));
  await play(f, [], ({ text }) => text === "Then let us begin...");
  await h.continueLine(f);
  assert.equal(blocked(f), true, "the scene is running");
  return f;
}

/** Up to the continue past Malignius's threat. */
async function threatened(t) {
  const f = enter(t, { stage: 50, place: "malignius" });
  await h.talk(f, npc(f, "MALIGNIUS_MORTIFER", "malignius"));
  await play(f, ["Where can I get clothes like those?"], ({ text }) => text.startsWith("How about if I turn you into a mushroom"));
  await h.continueLine(f);
  assert.equal(blocked(f), true, "he is casting");
  return f;
}

for (const [way, leave] of Object.entries(WAYS_OUT)) {
  for (let wait = 0; wait < 6; wait++) {
    test(`the blessing, ${way} ${wait} ticks in: nothing is blessed or taken, and the player is let go`, async (t) => {
      const f = await blessing(t);
      h.ticks(f, wait);
      leave(f);
      h.tick(f);
      assert.equal(blocked(f), false, "let go on the next tick");
      h.ticks(f, 7);
      assert.deepEqual([h.stage(f), held(f, "MAGIC_SECATEURS"), ...BLESSING_ITEMS.map((item) => held(f, item))], [60, 0, 1, 1, 1, 1]);
      assert.equal(h.shown(f), null, "no line follows");
      assert.equal(blocked(f), false);
    });
  }

  test(`the mushroom, ${way} before the flame lands: no mushroom grows elsewhere`, async (t) => {
    const f = await threatened(t);
    leave(f);
    h.ticks(f, 4);
    assert.equal(f.player.getNpcTransformationId(), -1);
    assert.equal(h.shown(f), null);
    assert.equal(blocked(f), false);
  });

  test(`the squeeze, ${way} in its tick: the player is not pulled into the grove`, async (t) => {
    const f = enter(t, { stage: 70, at: OUTSIDE_GROVE, items: ["MAGIC_SECATEURS"] });
    await h.clickObject(f, GROVE_WALL_LOC, GROVE_WALL);
    await h.continueLine(f);
    await h.continueLine(f);
    assert.equal(blocked(f), true, "sidestepping");
    leave(f);
    const left = at(f);
    h.ticks(f, 3);
    assert.deepEqual(at(f), left);
    assert.equal(owned(f).length, 0, "no copy, no Tanglefoot");
    assert.equal(blocked(f), false);
  });
}

test("the mushroom, moved away inside it: the player's own look and legs come back on the next tick", async (t) => {
  const f = await threatened(t);
  h.ticks(f, 3);
  assert.notEqual(f.player.getNpcTransformationId(), -1);
  WAYS_OUT["moved away"](f);
  h.tick(f);
  assert.equal(f.player.getNpcTransformationId(), -1);
  assert.equal(h.shown(f), null);
  assert.equal(blocked(f), false);
});

for (const [scene, begin, wait] of [["blessing", blessing, 2], ["mushroom", threatened, 4]]) {
  test(`the ${scene}: a player who dies in it is held by the death until the respawn`, async (t) => {
    const f = await begin(t);
    h.ticks(f, wait);
    f.player.setHitpoints(0);
    for (let i = 0; i < 20 && f.player.getHitpoints() <= 0; i++) {
      assert.equal(blocked(f), true, `${i} ticks after the blow`);
      await worldTicks(f);
    }
    assert.ok(f.player.getHitpoints() > 0, "respawned");
    assert.equal(blocked(f), false);
    assert.equal(f.player.getNpcTransformationId(), -1);
  });
}

test("the squeeze goes on when another system cancels the player's tasks", async (t) => {
  const f = enter(t, { stage: 70, at: OUTSIDE_GROVE, items: ["MAGIC_SECATEURS"] });
  await h.clickObject(f, GROVE_WALL_LOC, GROVE_WALL);
  await h.continueLine(f);
  await h.continueLine(f);
  h.core.TaskManager.cancelTasks(f.player);
  h.ticks(f, 2);
  assert.equal(blocked(f), false);
  assert.ok(owned(f).length > 0, "in the copy");
});
