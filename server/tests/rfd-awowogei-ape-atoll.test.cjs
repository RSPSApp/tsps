// Run after `yarn build`: node --test tests/rfd-awowogei-ape-atoll.test.cjs
// Freeing King Awowogei on Ape Atoll (issue #8321), with the real plugins, map and packets: the guards who stand in the
// way, the wise monkeys' question, the red banana tree and the stuffed snake's eat prompt.
"use strict";
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "recipe_for_disaster";
const GUARD = { plain: 5275, bearded: 5276, corner: 5277, entrance: 5278 };
const MONKEYS = { Mizaru: 2975, Kikazaru: 2976, Iwazaru: 2977 };
const TREE = 15580, TREE_VARBIT = 1918, ROPE = 954, RED_BANANA = 7572, GORILLA_GREEGREE = 4026, STUFFED_SNAKE = 7579,
  SPEAK_AMULET = 4021;
const STATE = "recipe-for-disaster:awowogei-state", STAGE = "recipe-for-disaster:awowogei-stage";
const TOLD_OF_TREE = 16 | 64 | 4096;
const YES = 0, NO = 1;

before(() => h.setup([[2696, 2785], [2802, 2757], [2802, 2785]], { definitions: true }));
after(() => h.teardown());

const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId?.() === id);

async function wear(f, id, option) {
  f.player.getInventory().adds(id, 1);
  await f.connection.dispatch([{ type: "inventory_action", itemId: id, slot: slotOf(f, id), widgetId: 149 << 16, option, optionIndex: 2 }]);
  h.ticks(f, 3);
  assert.equal(has(f, id), 0, `${option} ${id}`);
}

/** A player told of the tree, as a gorilla unless `human`. */
async function player(t, at, { items = [], state = TOLD_OF_TREE, stage = 20, human = false, speak = false } = {}) {
  const f = h.actor(t, { stage: 4, at, items, done: ["monkey_madness_i"], attributes: { [STATE]: state, [STAGE]: stage } });
  h.ticks(f, 2);
  if (!human) await wear(f, GORILLA_GREEGREE, "Hold");
  if (speak) await wear(f, SPEAK_AMULET, "Wear");
  return f;
}

test("the Elder Guards keep to their tiles", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  const guards = spawns.filter(({ id }) => id === GUARD.corner || id === GUARD.entrance);
  // The same two tiles in every recording that shows them (rsprox revisions 224-243), without one step.
  assert.deepEqual(guards.map(({ x, y, wanderRadius }) => [x, y, wanderRadius]), [[2798, 2760, 0], [2801, 2757, 0]]);
});

test("the bearded guards can't be walked through, the plain Monkey Guard can", async (t) => {
  for (const [name, passes] of [["bearded", false], ["corner", false], ["entrance", false], ["plain", true]]) {
    // The guard fills 2801-2802,2757-2758: the whole doorway to the King.
    const f = await player(t, [2801, 2756, 0]);
    const guard = h.spawn(f, GUARD[name], [2801, 2757, 0]);
    guard.getMovementQueue().setBlockMovement(true);
    f.player.getMovementQueue().walkStep(0, 1);
    h.ticks(f, 2);
    assert.deepEqual(tile(f), [2801, passes ? 2757 : 2756, 0], name);
    h.core.World.getNpcs().remove(guard);
  }
});

test("the entrance guard lets a monkey who has finished Monkey Madness I through himself, both ways", async (t) => {
  const f = await player(t, [2801, 2756, 0], { speak: true });
  const guard = h.spawn(f, GUARD.entrance, [2801, 2757, 0]);
  guard.getMovementQueue().setBlockMovement(true);
  for (const row of [2759, 2756]) {
    await h.talk(f, guard);
    for (let i = 0; i < 40 && tile(f)[1] !== row; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
    h.ticks(f, 3);
    assert.deepEqual(tile(f), [2802, row, 0]);
  }
});

test("each wise monkey answers about the King's favourite dish", async (t) => {
  for (const [name, id] of Object.entries(MONKEYS)) {
    const f = await player(t, [2790, 2795, 0], { state: 64, stage: 10, speak: true });
    const monkey = h.spawn(f, id, [2791, 2795, 0]);
    monkey.getMovementQueue().setBlockMovement(true);
    await h.talk(f, monkey);
    for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
    const option = h.shown(f)?.text.split("|").find((text) => /favourite dish/i.test(text));
    assert.ok(option, `${name}: ${h.shown(f)?.text}`);
    const from = f.said.length;
    await h.choose(f, option);
    for (let i = 0; i < 60 && h.shown(f); i++) {
      if (h.shown(f).text.startsWith("Every monkey knows")) assert.equal(varbit(f, 1914), 20, "with the last line");
      await h.continueLine(f);
    }
    // rsprox.com recording 2004023 ticks 811-866: fourteen lines, from Mizaru's first to where the snakes live.
    const lines = f.said.slice(from).map(({ text }) => text);
    assert.equal(lines.length, 14, `${name}: ${lines.join(" / ")}`);
    assert.match(lines[0], /^How do you know about that/);
    assert.match(lines[9], /^The King has a real soft spot for Roasted Giant Snake/);
    assert.match(lines[13], /^Every monkey knows where to get hold of nuts and bananas/);
    assert.equal(varbit(f, 1914), 20);
    h.core.World.getNpcs().remove(monkey);
  }
});

/** What the pull sends, by tick from the first of it. */
function recordPull(t, f) {
  const sender = f.player.getPacketSender(), log = [];
  let start = null;
  const note = (...entry) => log.push([f.tick - (start ??= f.tick), ...entry]);
  const spy = (target, name, before) => {
    const original = target[name];
    t.mock.method(target, name, function (...args) { before(...args); return original.apply(this, args); });
  };
  spy(sender, "sendVarbit", (id, value) => { if (id === TREE_VARBIT && sender.getVarbit(id) !== value) note("varbit", value); });
  spy(f.player, "performAnimation", (animation) => note("player", animation.getId()));
  spy(sender, "sendObjectAnimation", (object, animation) =>
    note("tree", object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getType(), object.getFace(), animation.getId()));
  spy(sender, "sendSound", (id) => note("sound", id));
  return { log, at: () => (start === null ? null : f.tick - start) };
}
const useRope = (f) => f.connection.dispatch([{ type: "item_on_object", itemId: ROPE, slot: slotOf(f, ROPE), widgetId: 149 << 16, objectId: TREE, x: 2696, y: 2785 }]);

test("the red banana tree bends with the gorilla, who gets the banana three ticks later", async (t) => {
  // Live's way there from the east (local 1003229 tick 4079), and from the pull tile itself (tick 4096).
  // And from the north (rsprox.com 2004023 tick 1455), which also ends beside the tree first.
  for (const from of [[2703, 2784, 0], [2696, 2788, 0], [2696, 2784, 0]]) {
    const f = await player(t, from, { items: [ROPE] });
    const pull = recordPull(t, f);
    await useRope(f);
    const arrived = [];
    for (let i = 0; i < 20 && pull.at() === null; i++) { arrived.push(tile(f).join()); h.tick(f); }
    if (from[0] > 2700 || from[1] > 2784) assert.equal(arrived.at(-1), "2697,2784,0", "beside the tree first");
    h.ticks(f, 1);
    assert.deepEqual(tile(f), [2696, 2784, 0], "then to its south-west, under the rope");
    assert.equal(has(f, RED_BANANA), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "held while it bends");
    h.ticks(f, 3 - pull.at());
    assert.deepEqual(pull.log, [
      [0, "varbit", 2], [0, "player", 3479], [0, "tree", TREE, 2696, 2785, 10, 2, 3478], [0, "sound", 1032], [3, "varbit", 3],
    ]);
    assert.equal(has(f, RED_BANANA), 1);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    // Tick 4089: another go with one in hand only gets the message.
    const sent = pull.log.length;
    await useRope(f);
    h.ticks(f, 6);
    assert.equal(f.messages.at(-1).text, "You already have one Red Banana, better not take another.");
    assert.equal(pull.log.length, sent);
  }
});

test("a player taken away while the tree bends gets no banana and is let go", async (t) => {
  for (const delay of [0, 2]) {
    const f = await player(t, [2697, 2784, 0], { items: [ROPE] });
    const pull = recordPull(t, f);
    await useRope(f);
    for (let i = 0; i < 20 && pull.at() === null; i++) h.tick(f);
    h.ticks(f, delay);
    f.player.moveTo(new h.core.Location(2802, 2756, 0));
    h.ticks(f, 6);
    assert.equal(has(f, RED_BANANA), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(varbit(f, TREE_VARBIT), 1, "the tree stands as before");
  }
});

test("the pull keeps to its own hold, and the banana to a gorilla", async (t) => {
  const f = await player(t, [2697, 2784, 0], { items: [ROPE] });
  const pull = recordPull(t, f);
  await useRope(f);
  for (let i = 0; i < 20 && pull.at() === null; i++) h.tick(f);
  f.player.getMovementQueue().setBlockMovement(true); // another owner's hold
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(-1, 0));
  h.ticks(f, 6);
  assert.equal(has(f, RED_BANANA), 0, "no gorilla any more");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "not ours to release");
  f.player.getMovementQueue().setBlockMovement(false);
});

test("the stuffed snake asks before it is eaten", async (t) => {
  const f = await player(t, [2802, 2756, 0], { items: [STUFFED_SNAKE], human: true, stage: 40 });
  const { core } = h;
  const hitpoints = () => f.player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
  f.player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 50).setCurrentLevel(core.Skill.HITPOINTS, 10, false);
  const eat = async () => {
    await f.connection.dispatch([{ type: "inventory_action", itemId: STUFFED_SNAKE, slot: slotOf(f, STUFFED_SNAKE), widgetId: 149 << 16, option: "Eat", optionIndex: 1 }]);
    h.ticks(f, 2);
  };
  await eat();
  const menu = h.shown(f);
  assert.deepEqual([menu?.title, menu?.text], ["Are you sure you want to eat the cooked snake?", "Yes|No"]);
  assert.deepEqual([has(f, STUFFED_SNAKE), hitpoints()], [1, 10]);
  await h.choose(f, menu.text.split("|")[NO]);
  h.ticks(f, 3);
  assert.deepEqual([h.shown(f), has(f, STUFFED_SNAKE), hitpoints()], [null, 1, 10], "No keeps it");
  await eat();
  // Moved while the question is open: still eaten.
  const from = slotOf(f, STUFFED_SNAKE), items = f.player.getInventory().getItems();
  [items[from], items[20]] = [items[20], items[from]];
  await h.choose(f, menu.text.split("|")[YES]);
  h.ticks(f, 3);
  assert.deepEqual([has(f, STUFFED_SNAKE), hitpoints()], [0, 30], "Yes eats it");
});
