// Run after `yarn build`: node --test tests/mountain-daughter-rock-and-pearl.test.cjs
// The half rock and the White Pearl as public rsprox.com recordings show them: a35486c48f65468fb04055209e28f1aa
// t1263-t1283 (the rock), a9ef97797f5b42799d7db87cf93980b7 t88-t96 (the fruit).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "mountain_daughter";

const PICKAXE = 1265, HALF = 4487, PEARL = 4485, SEED = 4486, GLOVES = 1059, BONES = 526;
const ROCK = 5895, SPLIT = 5896, ROCK_AT = [2799, 3660], BY_ROCK = [2799, 3662, 0], BUSH = 5856, BUSH_AT = [2849, 3497], BY_BUSH = [2849, 3498, 0];
const A = (name) => `mountain-daughter:${name}`;
const LOOK = "You take a look around and see none of the camp dwellers about...";
const SPLITS = "With a few swings of your pick, you split off a part of the rock and sneakily put it in your pocket.";

before(() => h.setup([[2799, 3660], [2849, 3497]], { definitions: true }));
after(() => h.teardown());

function visitor(t, options) {
  const f = h.actor(t, { stage: 20, done: [], ...options });
  f.boxes = [];
  const sender = f.player.getPacketSender(), animate = sender.sendObjectAnimation.bind(sender), add = sender.sendObject.bind(sender);
  f.locs = [];
  sender.sendObject = (o, ...rest) => { f.locs.push([f.tick, o.getId()]); return add(o, ...rest); };
  sender.sendObjectAnimation = (o, a) => { f.locs.push([f.tick, o.getId(), a.getId()]); return animate(o, a); };
  h.tick(f);
  return f;
}
const miner = (t, options) => visitor(t, { at: BY_ROCK, items: [PICKAXE], attributes: { [A("relations")]: 30 }, ...options });
const count = (f, id) => f.player.getInventory().getAmount(id);
const texts = (f) => f.messages.filter((m) => m.type === undefined && !/music track/.test(m.text)).map((m) => m.text);
const relations = (f) => f.player.getAttribute(A("relations"));
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const swing = async (f, id = ROCK) => {
  await f.connection.dispatch([{ type: "item_on_object", itemId: PICKAXE, slot: f.player.getInventory().getSlotForItemId(PICKAXE), widgetId: 149 << 16, objectId: id, x: ROCK_AT[0], y: ROCK_AT[1] }]);
  for (let i = 0; i < 6 && !h.shown(f) && !held(f); i++) h.tick(f);
};
const item = (f, id, option) => h.dispatch(f, { type: "inventory_action", widgetId: 3214, slot: f.player.getInventory().getSlotForItemId(id), itemId: id, option });
const itemInBox = (f) => f.calls.filter((c) => /^sendItemOnInterface/.test(c.name)).at(-1)?.args;
const rockNow = () => { const { MapObjects, Location } = h.core, at = new Location(...ROCK_AT, 0); return [ROCK, SPLIT].filter((id) => MapObjects.get(id, at)); };
const whole = (f) => { for (let i = 0; i < 12 && rockNow()[0] !== ROCK; i++) h.tick(f); assert.deepEqual(rockNow(), [ROCK]); };

test("the look around, the swings, the split rock and the half in its box (t1265-t1283)", async (t) => {
  const f = miner(t);
  await swing(f);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["StatementDialogue", LOOK]);
  h.ticks(f, 5);
  assert.deepEqual([held(f), count(f, HALF)], [false, 0], "the swing waits for the box");
  const from = f.tick;
  await h.continueLine(f);
  const zero = f.animations.at(-1).tick;
  assert.ok(zero - from <= 1);
  for (let i = f.tick; i < zero + 6; i++) { assert.equal(count(f, HALF), 0); assert.equal(h.shown(f), null); h.tick(f); }
  assert.deepEqual(f.animations.map((a) => [a.tick - zero, a.id]), [[0, 625], [6, -1]].map(([at, id]) => [at, id === -1 ? h.core.Animation.DEFAULT_RESET_ANIMATION.getId() : id]));
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => [c.tick - zero, ...c.args.slice(0, 2)]), [[0, 1708, 5]]);
  assert.deepEqual(f.locs.filter(([, id]) => id === SPLIT).map(([at, ...what]) => [at - zero, ...what]), [[3, SPLIT], [3, SPLIT, 1761]]);
  assert.deepEqual([h.shown(f).text, count(f, HALF), relations(f), held(f)], [SPLITS, 1, 40, false]);
  assert.deepEqual(itemInBox(f).slice(1, 3), [HALF, 400]);
  h.ticks(f, 5);
  assert.deepEqual(rockNow(), [SPLIT]);
  h.tick(f);
  assert.deepEqual(rockNow(), [ROCK], "whole again nine ticks after it split");
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "no second line");
  assert.deepEqual(texts(f), []);
});

test("a second half is refused, and no pickaxe or no errand does nothing", async (t) => {
  const f = miner(t, { items: [PICKAXE, HALF] });
  await swing(f);
  assert.deepEqual([texts(f), held(f)], [["While two halves make one whole, it's better to just have half a rock."], false]);
  const early = miner(t, { attributes: { [A("relations")]: 20 } });
  await swing(early);
  assert.deepEqual([h.shown(early), held(early)], [null, false]);
});

test("a full pack: no half and nothing set, and the rock is whole again", async (t) => {
  const f = miner(t, { items: [PICKAXE, ...Array(27).fill(BONES)] });
  await swing(f); await h.continueLine(f);
  h.ticks(f, 7);
  assert.deepEqual([count(f, HALF), relations(f), held(f)], [0, 30, false]);
  whole(f);
});

for (const [how, act] of [
  ["a teleport", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
  ["a death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
  ["cancelled tasks", (f) => h.core.TaskManager.cancelTasks(f.player)],
  ["a logout", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
]) test(`${how} on any tick of the swings lets go, with no half in hand`, async (t) => {
  for (let after = 0; after < 6; after++) {
    const f = miner(t);
    await swing(f); await h.continueLine(f);
    h.ticks(f, after);
    act(f);
    h.ticks(f, 2);
    assert.deepEqual([held(f) && how !== "a death", count(f, HALF), relations(f)], [false, 0, 30], `tick ${after}`);
    if (how === "a logout") h.core.TaskManager.cancelTasks(f.player);
    h.ticks(f, 8);
    assert.equal(count(f, HALF), 0, `tick ${after}`);
    whole(f);
  }
});

test("two players: the later swing finds the rock split, and so does a pickaxe on the halves", async (t) => {
  const f = miner(t), g = miner(t, { at: [2798, 3660, 0] });
  await swing(f); await swing(g);
  await h.continueLine(f); await h.continueLine(g);
  for (let i = 0; i < 7; i++) h.tick(f);
  assert.deepEqual([count(f, HALF), count(g, HALF)], [1, 0]);
  assert.deepEqual(texts(g), ["Someone else just had the same idea!"]);
  assert.deepEqual(rockNow(), [SPLIT]);
  const late = miner(t);
  await swing(late, SPLIT);
  assert.deepEqual([texts(late), held(late)], [["Someone else just had the same idea!"], false]);
  whole(f);
  await swing(g); await h.continueLine(g); h.ticks(g, 7);
  assert.equal(count(g, HALF), 1);
  whole(g);
});

const picker = (t, options = {}) => {
  const { gloves = true, ...rest } = options;
  const f = visitor(t, { at: BY_BUSH, attributes: { [A("food")]: 10 }, ...rest });
  if (gloves) f.player.getEquipment().setItem(h.core.Equipment.HANDS_SLOT, new h.core.Item(GLOVES, 1));
  return f;
};
const pick = (f) => h.clickObject(f, BUSH, BUSH_AT, 3);

test("the fruit comes with its box (t89), and is eaten in its slot (t96)", async (t) => {
  const f = picker(t, { items: [BONES, BONES] });
  await pick(f);
  assert.equal(h.shown(f).text, "Your gloves protect you from the thorns as you pick the White Pearl fruit.");
  assert.deepEqual([count(f, PEARL), itemInBox(f).slice(1, 3)], [1, [PEARL, 400]]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(texts(f), []);
  f.player.getInventory().deleteNumber(BONES, 1);
  f.player.setHitpoints(5);
  const from = f.calls.length;
  await item(f, PEARL, "Eat");
  assert.deepEqual(texts(f), ["You eat the White Pearl and spit out the seed when you're done. Mmm, tasty."]);
  assert.deepEqual([count(f, PEARL), f.player.getInventory().getItems()[2].getId(), f.player.getHitpoints()], [0, SEED, 7]);
  assert.equal(f.animations.at(-1).id, 829);
  assert.deepEqual(f.calls.slice(from).filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]), [2393]);
});

test("the bush without gloves, with a fruit, with a seed, and with no room", async (t) => {
  const bare = picker(t, { gloves: false });
  bare.player.setHitpoints(9);
  await pick(bare); h.ticks(bare, 3);
  assert.deepEqual([texts(bare), bare.player.getHitpoints(), count(bare, PEARL)], [["Ouch! You just stuck your hand into some very sharp thorns."], 5, 0]);
  const one = picker(t, { items: [PEARL] });
  await pick(one); h.ticks(one, 3);
  assert.deepEqual([texts(one), count(one, PEARL)], [["No need, you already have one of these."], 1]);
  const seed = picker(t, { items: [SEED] });
  await pick(seed); h.ticks(seed, 3);
  assert.deepEqual([texts(seed), count(seed, PEARL)], [["You're content with having the seed of the fruit."], 0]);
  const full = picker(t, { items: Array(28).fill(BONES) });
  await pick(full); h.ticks(full, 3);
  assert.deepEqual([h.shown(full), count(full, PEARL)], [null, 0]);
});

test("a second fruit or seed is left on the ground (the Wiki's refusals)", async (t) => {
  for (const [id, words] of [[PEARL, "One piece of the White Pearl fruit is enough for you."], [SEED, "One seed should be enough."]]) {
    const f = picker(t, { items: [id] });
    const { ItemOnGroundManager: ground } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
    ground.registerLocation(f.player, new h.core.Item(id, 1), f.player.getLocation().clone());
    await f.connection.dispatch([{ type: "ground_item_action", itemId: id, x: BY_BUSH[0], y: BY_BUSH[1], optionIndex: 3 }]);
    h.ticks(f, 3);
    assert.deepEqual([texts(f), count(f, id)], [[words], 1]);
  }
});
