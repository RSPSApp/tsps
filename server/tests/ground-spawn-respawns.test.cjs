// Ground spawns with a respawn timer: taken by hand or by Telekinetic Grab, they come back after it.
// Real plugins, cache, map and committed spawns; every click is a client message, every respawn the real task.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { GroundItemSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { GroundItemRespawnTask } = require("../dist/game/task/impl/GroundItemRespawnTask");

h.key = "olafs_quest"; // the harness needs some quest; none is used
// item id, tile, respawn ticks
const TIMED = [
  [369, [2026, 5621, 0], 100], [10010, [1500, 3423, 0], 100], [7967, [2504, 10287, 0], 1], [298, [2569, 9897, 0], 100],
  [298, [2589, 9888, 0], 100], [7972, [2506, 10289, 0], 1], [6332, [3314, 6119, 0], 100], [5586, [2473, 4941, 0], 7],
  [4522, [2030, 9005, 0], 100], [2959, [3752, 3297, 1], 100], [10587, [3179, 4634, 0], 100],
];
const FORM = [11680, [2739, 3581, 1]];
const KEGS = [[3801, 2870, 1], [3801, 2876, 1], [3803, 2870, 1], [3803, 2876, 1]];
before(async () => {
  await h.setup([...TIMED.map(([, [x, y]]) => [x, y]), [2739, 3581], [3049, 3257], [3369, 9317], [3801, 2870], [3542, 9911], [2379, 4712], [1822, 4827], [1814, 4825]], { definitions: true });
  new GroundItemSpawnDefinitionLoader().load();
});
after(h.teardown);

const pile = (id, [x, y, z]) => ItemOnGroundManager.getGroundItem(null, id, new h.core.Location(x, y, z), null);
const has = (f, id) => f.player.getInventory().getAmount(id);

async function run(f, message) {
  await f.connection.dispatch([message]);
  for (let i = 0; i < 6; i++) { h.tick(f); ItemOnGroundManager.process(); }
}
function visitor(t, at) {
  const f = h.actor(t, { at });
  h.ticks(f, 3);
  f.messages.length = 0;
  return f;
}
const take = (f, itemId, [x, y]) => run(f, { type: "ground_item_action", itemId, x, y, option: "Take" });
async function grab(f, groundItemId, [x, y]) {
  const { Skill, Item, ItemIdentifiers, CacheDefinitions } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.MAGIC, 99, false);
  for (const rune of [ItemIdentifiers.LAW_RUNE, ItemIdentifiers.AIR_RUNE]) f.player.getInventory().add(new Item(rune, 5), false);
  const spell = CacheDefinitions.getSpellByName("Telekinetic Grab");
  await run(f, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId, groundItemId, x, y });
}
/** Runs the respawn tasks the manager schedules, and returns the delays they asked for. */
function captureRespawns(t) {
  const tasks = [], submit = TaskManager.submit.bind(TaskManager);
  t.mock.method(TaskManager, "submit", (task) => {
    if (task instanceof GroundItemRespawnTask) { task.setRunning(true); tasks.push(task); } else submit(task);
  });
  return tasks;
}
function finish(task, id, at) {
  for (let i = 1; i < task.getDelay(); i++) { task.tick(); assert.equal(pile(id, at), null, "back too soon"); }
  task.tick();
  assert.ok(pile(id, at), "back");
}

for (const [id, at, ticks] of TIMED) {
  test(`${id} at ${at}: taken by hand or by Telekinetic Grab, it comes back after ${ticks} ticks`, async (t) => {
    const spawn = pile(id, at);
    assert.ok(spawn, "spawned");
    assert.deepEqual([spawn.respawns(), spawn.getRespawnTimer()], [true, ticks]);
    const tasks = captureRespawns(t);
    const taker = visitor(t, at);
    await take(taker, id, at);
    assert.equal(has(taker, id), 1);
    assert.equal(pile(id, at), null, "gone while it waits");
    assert.deepEqual(tasks.map((task) => task.getDelay()), [ticks]);
    finish(tasks.pop(), id, at);

    const caster = visitor(t, at);
    await grab(caster, id, at);
    assert.equal(has(caster, id), 1, "grabbed");
    assert.equal(pile(id, at), null);
    assert.deepEqual(tasks.map((task) => task.getDelay()), [ticks]);
    finish(tasks.pop(), id, at);
  });
}

test("Telekinetic Grab is refused on the hat and Cabin Fever's two copies", async (t) => {
  for (const [id, at] of [[740, [2379, 4712, 0]], [7155, [1822, 4827, 1]], [7156, [1814, 4825, 0]]]) {
    assert.ok(pile(id, at), "there");
    const f = visitor(t, at);
    await grab(f, id, at);
    assert.equal(has(f, id), 0);
    assert.ok(pile(id, at), "still there");
    assert.equal(pile(id, at).respawns(), false);
  }
});

const texts = (f) => f.messages.map((message) => message.text);

test("Ahab's beer and the genie's lamp can't be taken or grabbed, and he and the genie say so", async (t) => {
  for (const [id, at, take_, spell] of [
    [6561, [3049, 3257, 0], ["Ahab", "Sorry!"], "I can't use Telekinetic Grab on this object."],
    [6796, [3369, 9317, 0], ["Genie", "Hey get your hands off my house."], "Hey, no casting spells on my house!"],
  ]) {
    assert.equal(pile(id, at).respawns(), false);
    const f = visitor(t, at);
    await take(f, id, at);
    assert.equal(has(f, id), 0);
    assert.ok(pile(id, at), "still there");
    assert.ok(f.said.some((line) => take_.includes(line.who) || take_.includes(line.text)), "his words: " + JSON.stringify(f.said.map((l) => [l.who, l.text])));
    const g = visitor(t, at);
    await grab(g, id, at);
    assert.equal(has(g, id), 0);
    assert.ok(pile(id, at), "still there");
    assert.ok(texts(g).includes(spell) || g.said.some((line) => line.text === spell), "the spell's line");
  }
});

test("the four kegs and the stick are not lying about; the ship's kegs can't be grabbed", async (t) => {
  for (const at of KEGS) {
    assert.equal(pile(10898, at), null);
    assert.ok(pile(10885, at), "the display keg is");
  }
  assert.equal(pile(4179, [3542, 9911, 0]), null);
  const f = visitor(t, KEGS[0]);
  await grab(f, 10885, KEGS[0]);
  assert.equal(has(f, 10885), 0);
  assert.deepEqual(texts(f), ["The barrel is too unstable to telegrab."]);
  assert.ok(pile(10885, KEGS[0]));
});

test("the address form comes back after 1 tick and is given only while the guard asks for evidence; the spell is refused", async (t) => {
  const [id, at] = FORM;
  assert.deepEqual([pile(id, at).respawns(), pile(id, at).getRespawnTimer()], [true, 1]);
  const tasks = captureRespawns(t);
  h.key = "kings_ransom";
  const early = h.actor(t, { at, stage: 0, done: [] });
  const during = h.actor(t, { at, stage: 10, done: [] });
  h.key = "olafs_quest";
  for (const f of [early, during]) { h.ticks(f, 3); f.messages.length = 0; }
  await take(early, id, at);
  assert.equal(has(early, id), 0);
  assert.ok(pile(id, at), "stays");
  assert.ok(early.said.some((line) => /Apply now for great savings/.test(line.text)), "its text shows");
  await take(during, id, at);
  assert.equal(has(during, id), 1);
  assert.deepEqual(tasks.map((task) => task.getDelay()), [1]);
  finish(tasks.pop(), id, at);
  await take(during, id, at);
  assert.equal(has(during, id), 1, "not a second one while it is carried");
  assert.ok(pile(id, at));
  const caster = visitor(t, at);
  await grab(caster, id, at);
  assert.equal(has(caster, id), 0);
  assert.ok(pile(id, at), "can't be telegrabbed");
});

test("Cabin Fever's copies: a second Take in one tick gives one, and the tinderbox's spell line is the Wiki's", async (t) => {
  for (const [id, at, real] of [[7155, [1822, 4827, 1], 954], [7156, [1814, 4825, 0], 590]]) {
    const f = visitor(t, at);
    const message = { type: "ground_item_action", itemId: id, x: at[0], y: at[1], option: "Take" };
    await f.connection.dispatch([message, message]);
    for (let i = 0; i < 6; i++) { h.tick(f); ItemOnGroundManager.process(); }
    assert.equal(has(f, real), 1, "one real item");
    assert.ok(pile(id, at), "the copy stays");
  }
  const f = visitor(t, [1814, 4825, 0]);
  await grab(f, 7156, [1814, 4825]);
  assert.deepEqual(texts(f), ["You can't cast this spell on that object."]);
});
