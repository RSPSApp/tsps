// Run after `yarn build`: node --test tests/mfwma-larrys-boat.test.cjs
// Making Friends with My Arm, from the roof to Larry's boat. The cache stands My Arm on the roof (8412) while my2arm_status is
// 5-24 and by the boat (8413) while it is 25-34, and Quest Helper has 10 My Arm, 20 Larry, 25 Larry again, 30 his boat.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "making_friends_with_my_arm";
const STATUS = 6528, ROOF = 8412, BY_BOAT = 8413, MY_ARM = 742, BOAT = 21176, LARRY = 828;
const DONE = ["cold_war", "my_arms_big_adventure", "swan_song"];

before(() => h.setup([[2830, 3698], [2708, 3732], [2855, 3963]], { definitions: true }));
after(() => h.teardown());

/** The last my2arm_status sent, and the form each My Arm placeholder has at it. */
function shownMyArms(f) {
  const value = f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === STATUS).at(-1).args[1];
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const at = (id) => { const { transforms } = CacheDefinitions.getNpc(id); return transforms[value] ?? transforms.at(-1); };
  return { value, roof: at(ROOF) === MY_ARM, boat: at(BY_BOAT) === MY_ARM };
}

/** Wiki (Tree (Weiss)): the rope is climbed up with 68 Agility. */
function agility(f, level) {
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, level, false).setMaxLevels(h.core.Skill.AGILITY, level, false);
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

// The cache's Tree at the ledge (33327) shows its rope from my2arm_status 45, and Quest Helper sends the player to Boulder at 45
// and 46, and to the broken fence from 50.
test("the tied rope shows on the tree, and Boulder's talk moves the client on to the fence", (t) => {
  const f = h.actor(t, { stage: 40, at: [2853, 3961, 0], done: DONE });
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const { transforms } = CacheDefinitions.getObject(33327);
  const sent = () => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === STATUS).at(-1).args[1];
  const TREE = 33186, ROPED = 33187;
  h.quest().setStage(f.player, 40);
  assert.deepEqual([sent(), transforms[sent()]], [40, TREE]);
  h.quest().setStage(f.player, 41);
  assert.deepEqual([sent(), transforms[sent()]], [45, ROPED]);
  h.quest().setStage(f.player, 45);
  assert.equal(sent(), 50);
});

test("the rope used on the trail is tied, and lands the player where the ledge is next", async (t) => {
  const f = h.actor(t, { stage: 40, at: [2855, 3964, 0], done: DONE, items: [954] });
  await h.dispatch(f, { type: "item_on_object", itemId: 954, slot: 0, objectId: 33328, x: 2854, y: 3962, widgetId: 149 << 16 });
  h.ticks(f, 4);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2853, 3961, 0]);
  assert.equal(f.player.getInventory().getAmount(954), 0);
  assert.equal(f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === STATUS).at(-1).args[1], 45);
});

// Quest Helper has the player use the rope on the Tree (33327 at 2853,3962), which stands up on the ledge. 2855,3964, where the second
// rockslide lands, is the one tile below it a player can stand on.
test("the rope used on the tree from the shore is tied too, and the tree is climbed by again", async (t) => {
  const SHORE = [2855, 3964, 0];
  const f = h.actor(t, { stage: 40, at: SHORE, done: DONE, items: [954] });
  agility(f, 68);
  t.mock.method(Math, "random", () => 0.99); // no slip on the way up (Wiki: Tree (Weiss) can be failed)
  const at = () => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
  await h.dispatch(f, { type: "item_on_object", itemId: 954, slot: 0, objectId: 33327, x: 2853, y: 3962, widgetId: 149 << 16 });
  h.ticks(f, 6);
  assert.deepEqual([at(), f.player.getInventory().getAmount(954), h.stage(f)], [[2853, 3961, 0], 0, 41]);
  f.player.moveTo(new h.core.Location(...SHORE));
  h.ticks(f, 2);
  await h.clickObject(f, 33327, [2853, 3962]);
  h.ticks(f, 6);
  assert.deepEqual(at(), [2853, 3961, 0]);
});

test("a player back on the shore climbs by the rope already tied, and without one it is still wanted", async (t) => {
  const f = h.actor(t, { stage: 41, at: [2855, 3964, 0], done: DONE });
  agility(f, 68);
  t.mock.method(Math, "random", () => 0.99);
  const at = () => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
  const ROPE_TRAIL = 33328;
  await h.clickObject(f, ROPE_TRAIL, [2854, 3962]);
  assert.deepEqual(at(), [2855, 3964, 0], "no rope on the tree yet");
  f.player.setAttribute("making-friends-with-my-arm:rope-tied", true);
  await h.clickObject(f, ROPE_TRAIL, [2854, 3962]);
  assert.deepEqual(at(), [2853, 3961, 0]);
});

// Wiki (Tree (Weiss)): climbing the rope up needs 68 Agility, "it is possible to fail the rope climb while ascending the cliffside, in
// which case the player will fall all the way back down below the first rockslide, and take a moderate amount of damage".
test("a slip on the rope drops the player below the first rockslide, hurt and without the climb's XP", async (t) => {
  const f = h.actor(t, { stage: 41, at: [2855, 3964, 0], done: DONE, attributes: { "making-friends-with-my-arm:rope-tied": true } });
  agility(f, 68);
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.AGILITY);
  const hitpoints = f.player.getHitpoints();
  t.mock.method(Math, "random", () => 0);
  await h.clickObject(f, 33328, [2854, 3962]);
  h.ticks(f, 3);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2852, 3966, 0]);
  // The harness ticks no combat turn; the queue is drained as the player's own turn would.
  f.player.getCombat().getHitQueue().process(h.core.World.processCycle);
  assert.ok(f.player.getHitpoints() < hitpoints, "the fall hurts");
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.AGILITY), xp);
});
