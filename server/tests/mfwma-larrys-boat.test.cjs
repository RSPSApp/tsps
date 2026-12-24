// Run after `yarn build`: node --test tests/mfwma-larrys-boat.test.cjs
// Making Friends with My Arm, from the roof to Larry's boat. The cache stands My Arm on the roof (8412) while my2arm_status is
// 5-24 and by the boat (8413) while it is 25-34, and Quest Helper has 10 My Arm, 20 Larry, 25 Larry again, 30 his boat.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "making_friends_with_my_arm";
const STATUS = 6528, ROOF = 8412, BY_BOAT = 8413, MY_ARM = 742, BOAT = 21176, LARRY = 828;
const DONE = ["cold_war", "my_arms_big_adventure", "swan_song"];

before(() => h.setup([[2830, 3698], [2708, 3732]], { definitions: true }));
after(() => h.teardown());

/** The last my2arm_status sent, and the form each My Arm placeholder has at it. */
function shownMyArms(f) {
  const value = f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === STATUS).at(-1).args[1];
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const at = (id) => { const { transforms } = CacheDefinitions.getNpc(id); return transforms[value] ?? transforms.at(-1); };
  return { value, roof: at(ROOF) === MY_ARM, boat: at(BY_BOAT) === MY_ARM };
}

test("the client is sent the guide's value at each step, with My Arm where the player finds him", (t) => {
  const f = h.actor(t, { stage: 5, at: [2829, 3698, 0], done: DONE });
  const steps = [[5, 10, true, false], [10, 20, true, false], [20, 25, false, true], [25, 30, false, true], [30, 30, false, true]];
  for (const [stage, value, roof, boat] of steps) {
    h.quest().setStage(f.player, stage);
    assert.deepEqual(shownMyArms(f), { value, roof, boat }, `stage ${stage}`);
  }
});

test("Larry's boat takes the player to Weiss once he has lent it", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2707, 3734, 0], done: DONE });
  const larry = h.spawn(f, LARRY, [2706, 3734, 0]);
  await h.converse(f, () => h.talk(f, larry));
  await h.choose(f, "Can I transport My Arm in your boat?");
  for (let i = 0; i < 12 && !h.shown(f)?.text.startsWith("You want my boat?"); i++) {
    assert.equal(h.stage(f), 20);
    await h.continueLine(f);
  }
  assert.match(h.shown(f)?.text, /^You want my boat\?/);
  assert.equal(h.stage(f), 25);
  assert.equal(shownMyArms(f).value, 30);
  await h.dispatch(f, { type: "interface_close" });
  const lines = await h.converse(f, () => h.clickObject(f, BOAT, [2708, 3732]), ["Travel to Weiss."]);
  assert.ok(lines.length > 0, "Larry's talk about the trip");
  h.ticks(f, 20);
  assert.ok(h.stage(f) >= 35, `the coast of Weiss is reached (stage ${h.stage(f)})`);
});

test("cancel Larry at the menu and the boat still goes to the iceberg", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2707, 3734, 0], done: DONE });
  const larry = h.spawn(f, LARRY, [2706, 3734, 0]);
  await h.converse(f, () => h.talk(f, larry));
  assert.equal(h.shown(f)?.who, "menu");
  assert.equal(h.stage(f), 20);
  assert.equal(shownMyArms(f).value, 25);
  await h.dispatch(f, { type: "interface_close" });
  await h.clickObject(f, BOAT, [2708, 3732]);
  h.ticks(f, 5);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ(), h.stage(f)], [2660, 3989, 1, 20]);
});
