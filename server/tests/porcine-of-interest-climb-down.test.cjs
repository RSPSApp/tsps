// Run after `yarn build`: node --test tests/porcine-of-interest-climb-down.test.cjs
//
// Climbing down the strange hole of A Porcine of Interest, as five public rsprox.com recordings on normal
// worlds show it (docs/quests/a-porcine-of-interest/README.md). Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const [TALKED_SARAH, FOUND_CAVE, ATTACKED, HAS_GOGGLES, COMPLETE] = [2, 3, 4, 5, 9];
const HOLE = 40341, HOLE_AT = [3150, 3347];
const BESIDE = [3150, 3349, 0], BESIDE_EAST = [3151, 3349, 0], ON_THE_HOLE = [3151, 3348, 0], CAVE = [3158, 9713, 0];
const [CLIMB, CLIMB_DELAY, SOUTH] = [844, 15, 2];
const FADE = 174;
const [GOGGLES, ROPE] = [24942, 954];
const SOURHOG = 10436;
const [VARROCK_TABLET, ECTOPHIAL] = [8007, 4251];
const VARROCK_RUNES = [[563, 1], [556, 3], [554, 1]];
const DOWN = "You climb down the rope.";
const BUSY = 12393;
let core;

before(async () => {
  h.key = "a_porcine_of_interest";
  await h.setup([[3150, 3347], CAVE, [3212, 3424], [3660, 3520]], { definitions: true });
  core = h.core;
});
after(h.teardown);

const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const held = (f, id) => f.player.getInventory().getAmount(id);
const busy = (f, from) => f.calls.filter(({ tick, name, args }) => name === "sendVarbit" && args[0] === BUSY && tick >= from).map(({ tick, args }) => [tick - from, args[1]]);
const spam = (f) => f.messages.filter(({ text }) => text === DOWN);

function meet(t, { stage = FOUND_CAVE, from = BESIDE, goggles = false, items = [] } = {}) {
  const f = h.actor(t, { stage, at: from, done: [], items });
  if (goggles) f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(GOGGLES, 1));
  for (const skill of [core.Skill.MAGIC, core.Skill.HITPOINTS]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  const { player } = f, sender = player.getPacketSender();
  f.moves = []; f.poses = []; f.fades = [];
  const move = player.setForceMovement.bind(player);
  player.setForceMovement = (m) => {
    if (m) f.moves.push([f.tick, [m.getStart().getX(), m.getStart().getY()], [m.getStart().getX() + m.getEnd().getX(), m.getStart().getY() + m.getEnd().getY()], m.getSpeed(), m.getReverseSpeed(), m.getDirection()]);
    return move(m);
  };
  const pose = player.performAnimation.bind(player);
  player.performAnimation = (a) => { f.poses.push([f.tick, a.getId(), a.getDelay()]); return pose(a); };
  const mount = sender.mountSubInterface.bind(sender), close = sender.closeSubInterface.bind(sender);
  for (let i = 0; i < 10 && player.busy(); i++) h.tick(f);
  sender.mountSubInterface = (uid, group, ...rest) => { if (group === FADE) f.fades.push([f.tick, rest[1].postScripts[0].args[1] ? "out" : "in"]); return mount(uid, group, ...rest); };
  sender.closeSubInterface = (uid) => { if (uid === ((161 << 16) | 1)) f.fades.push([f.tick, "closed"]); return close(uid); };
  return f;
}

const click = (f) => f.connection.dispatch([{ type: "object_option", id: HOLE, x: HOLE_AT[0], y: HOLE_AT[1], clickType: 1 }]);

/** Clicks the hole and stops on the tick the climb starts. */
async function start(f) {
  await click(f);
  for (let i = 0; i < 5 && !f.poses.some(([, id]) => id === CLIMB); i++) h.tick(f);
  const pose = f.poses.find(([, id]) => id === CLIMB);
  assert.ok(pose, "the climb started");
  return pose[0];
}

// f63dde9689ae49f994b8686b3d13c38a t6823-6828, 554f05c8cb2a47e583ba6ae4fca47675 t764-769, c5626bac1a624b5ba2c357712bce254c t5665-5670,
// 1c2f1fe142bd49ffa18ac4313701507b t5182-5185 from (3150,3349); 657b862185944d3ca694360fa98f96e1 t903-906 from (3151,3349)
for (const from of [BESIDE, BESIDE_EAST]) {
  test(`from ${from.slice(0, 2)}: a slide onto the hole under a fade, the cave three ticks later`, async (t) => {
    const f = meet(t, { from });
    const T = await start(f);
    assert.deepEqual(f.moves, [[T, from.slice(0, 2), ON_THE_HOLE.slice(0, 2), 0, 60, SOUTH]]);
    assert.deepEqual(f.poses.find(([, id]) => id === CLIMB), [T, CLIMB, CLIMB_DELAY]);
    assert.deepEqual(at(f), ON_THE_HOLE);
    assert.deepEqual(f.fades, [[T, "out"]]);
    h.ticks(f, 2);
    assert.deepEqual([at(f), spam(f)], [ON_THE_HOLE, []]);
    h.tick(f);
    assert.deepEqual(at(f), CAVE);
    assert.deepEqual(spam(f).map(({ tick, type }) => [tick, type]), [[T + 3, core.ChatType.SPAM]]);
    h.ticks(f, 4);
    assert.deepEqual(f.fades, [[T, "out"], [T + 3, "in"], [T + 6, "closed"]]); // the shared fade; the recordings close it at T + 5
    assert.ok(f.player.getPrivateArea(), "in a cave of the player's own");
    assert.deepEqual(busy(f, T), [[1, 1], [3, 0]]); // f63dde96 t6824 and t6826
  });
}

// Two branches each declared the runner once: git kept both without a conflict, and no quest on the server loaded.
test("the quest file has one obstacle runner, and the quests plugin loads every quest", () => {
  const plugins = path.resolve(__dirname, "../plugins/quests");
  const source = fs.readFileSync(path.join(plugins, "quests/PorcineOfInterest.Quest.js"), "utf8");
  assert.equal(source.match(/\bObstacleRunner = require\(/g).length, 1);
  const names = require(path.join(plugins, "Quests.plugin.js")).QUESTS ?? [];
  assert.ok(names.includes("PorcineOfInterest"));
  for (const name of names) assert.equal(typeof require(path.join(plugins, "quests", `${name}.Quest`)), "function", name);
  const registered = h.QuestRuntime.getRegisteredQuests().map(({ key }) => key);
  assert.ok(registered.includes("a_porcine_of_interest") && registered.includes("zogre_flesh_eaters"), "up to the last ones");
});

// 657b862185944d3ca694360fa98f96e1 t906-907
test("the player walks again the tick after landing", async (t) => {
  const f = meet(t);
  await start(f);
  h.ticks(f, 3);
  assert.deepEqual(at(f), CAVE);
  await f.connection.dispatch([{ type: "move", worldX: 3158, worldY: 9711, modifierFlags: 0, run: false }]);
  h.ticks(f, 2);
  assert.notDeepEqual(at(f), CAVE);
});

test("with the goggles on, the Sourhog is down there", async (t) => {
  const f = meet(t, { stage: HAS_GOGGLES, goggles: true });
  await start(f);
  h.ticks(f, 3);
  const own = [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === SOURHOG && npc.getOwner?.() === f.player);
  assert.equal(own.length, 1);
});

test("the refusals still come before any climb", async (t) => {
  for (const [stage, words] of [[ATTACKED, "I think I find out more about that monster"], [HAS_GOGGLES, "I don't want to go back down there without wearing"]]) {
    const f = meet(t, { stage });
    await click(f);
    h.ticks(f, 3);
    assert.ok(h.shown(f)?.text.startsWith(words));
    assert.deepEqual([at(f), f.moves, f.fades], [BESIDE, [], []]);
  }
});

test("tying the rope is no climb", async (t) => {
  const f = meet(t, { stage: TALKED_SARAH, items: [ROPE] });
  await click(f);
  h.ticks(f, 2);
  assert.deepEqual([h.stage(f), held(f, ROPE), at(f), f.moves], [FOUND_CAVE, 0, BESIDE, []]);
});

test("after the quest the hole warns bare-eyed first, then climbs the same way, with no cave of one's own", async (t) => {
  const f = meet(t, { stage: COMPLETE });
  await h.clickObject(f, HOLE, HOLE_AT);
  assert.equal(h.shown(f).text, "This area is extremely dangerous without protective eyewear!");
  await h.continueLine(f);
  await h.choose(f, "Yes.");
  h.ticks(f, 6);
  assert.deepEqual([at(f), f.player.getPrivateArea()], [CAVE, null]);
});

// 554f05c8cb2a47e583ba6ae4fca47675 t764-767 clicks again at t766
test("clicking the hole again, or away, during the climb changes nothing", async (t) => {
  const f = meet(t);
  const T = await start(f);
  for (let i = 0; i < 2; i++) {
    await click(f);
    await f.connection.dispatch([{ type: "move", worldX: 3150, worldY: 3352, modifierFlags: 0, run: false }]);
    h.tick(f);
    assert.deepEqual(at(f), ON_THE_HOLE);
  }
  h.ticks(f, 6);
  assert.deepEqual([at(f), spam(f).length, f.moves.length], [CAVE, 1, 1]);
  assert.deepEqual(f.fades.map(([tick, what]) => [tick - T, what]), [[0, "out"], [3, "in"], [6, "closed"]]);
});

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const use = (f, id, option) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: id, slot: slotOf(f, id), option, optionIndex: 1 }]);
const ATTEMPTS = {
  "a teleport tablet": (f) => use(f, VARROCK_TABLET, "Break"),
  "the ectophial": (f) => use(f, ECTOPHIAL, "Empty"),
  "a teleport spell": (f) => {
    const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
  },
};
for (const [name, attempt] of Object.entries(ATTEMPTS)) {
  for (const wait of [0, 1, 2]) {
    test(`${name} ${wait} ticks into the climb leaves the player free, off the hole and with a clear screen`, async (t) => {
      const f = meet(t, { items: [VARROCK_TABLET, ECTOPHIAL] });
      for (const [id, amount] of VARROCK_RUNES) f.player.getInventory().add(new core.Item(id, amount), false);
      await start(f);
      h.ticks(f, wait);
      await attempt(f);
      h.ticks(f, 14);
      assert.notDeepEqual(at(f), ON_THE_HOLE);
      assert.equal(f.fades.at(-1)[1], "closed");
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      const inCave = String(at(f)) === String(CAVE);
      assert.equal(f.player.getPrivateArea() !== null, inCave, `at ${at(f)}`);
      assert.equal(spam(f).length <= 1, true);
    });
  }
}

test("a move by anything else ends the climb there, and no cave follows", async (t) => {
  const f = meet(t);
  await start(f);
  h.tick(f);
  f.player.moveTo(new core.Location(3212, 3424, 0));
  h.ticks(f, 6);
  assert.deepEqual([at(f), spam(f), f.player.getPrivateArea()], [[3212, 3424, 0], [], null]);
  assert.equal(f.fades.at(-1)[1], "closed");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("cancelled tasks put the player back beside the hole", async (t) => {
  const f = meet(t);
  await start(f);
  h.tick(f);
  core.TaskManager.cancelTasks(f.player);
  core.TaskManager.cancelTasks(f.player.getIndex());
  h.ticks(f, 6);
  assert.deepEqual([at(f), spam(f)], [BESIDE, []]);
  assert.equal(busy(f, 0).at(-1)[1], 0);
  assert.equal(f.fades.at(-1)[1], "closed");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a logout during the climb saves the player beside the hole", async (t) => {
  const f = meet(t);
  await start(f);
  h.tick(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  core.TaskManager.cancelTasks(f.player);
  assert.deepEqual(at(f), BESIDE);
  h.ticks(f, 6);
  assert.deepEqual([at(f), spam(f)], [BESIDE, []]);
});

test("a death during the climb leads to no cave", async (t) => {
  const f = meet(t);
  await start(f);
  h.tick(f);
  f.player.setHitpoints(0);
  h.ticks(f, 12);
  assert.deepEqual([spam(f), f.player.getPrivateArea()], [[], null]);
  assert.notDeepEqual(at(f), ON_THE_HOLE);
  assert.equal(f.fades.at(-1)[1], "closed");
});
