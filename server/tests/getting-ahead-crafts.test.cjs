// Run after `yarn build`: node --test tests/getting-ahead-crafts.test.cjs
//
// Getting Ahead's three heads and the nails: what the public recordings on docs/quests/getting-ahead/README.md show, and
// the refusals the Wiki quotes (Clay head, Fur head, Bloody head). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const FARM = [1240, 3682, 0];
const MOUNT = 20858;
let core, I;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([FARM], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const actor = (t, stage, items) => h.actor(t, { stage, at: FARM, items, done: [] });
const count = (f, id) => f.player.getInventory().getAmount(id);
const slot = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);

/** The last message, without the music plugin's line for a new area. */
const told = (f) => f.messages.filter(({ text }) => !text.includes("music track")).at(-1)?.text;

async function use(f, a, b) {
  await useSlots(f, slot(f, a), slot(f, b));
}

async function useSlots(f, slot, other) {
  const id = (at) => f.player.getInventory().get(at).getId();
  await h.dispatch(f, { type: "inventory_use_on", itemId: id(slot), slot,
    target: { kind: "inventory", itemId: id(other), slot: other } });
  h.tick(f);
}

test("the fur goes on and the needle and thread stay", async (t) => {
  const f = actor(t, 22, [I.CLAY_HEAD, I.BEAR_FUR, I.NEEDLE, I.THREAD]);
  await use(f, I.BEAR_FUR, I.CLAY_HEAD);
  await h.choose(f, "Yes.");
  assert.deepEqual([h.stage(f), count(f, I.FUR_HEAD), count(f, I.CLAY_HEAD), count(f, I.BEAR_FUR), count(f, I.NEEDLE), count(f, I.THREAD)], [24, 1, 0, 0, 1, 1]);
});

test("a costume needle sews without thread", async (t) => {
  const f = actor(t, 22, [I.CLAY_HEAD, I.BEAR_FUR, I.COSTUME_NEEDLE]);
  await use(f, I.BEAR_FUR, I.CLAY_HEAD);
  await h.choose(f, "Yes.");
  assert.deepEqual([h.stage(f), count(f, I.FUR_HEAD), count(f, I.COSTUME_NEEDLE)], [24, 1, 1]);
});

test("without a needle or thread: the Wiki's line and no menu", async (t) => {
  for (const kit of [[I.NEEDLE], [I.THREAD], []]) {
    const f = actor(t, 22, [I.CLAY_HEAD, I.BEAR_FUR, ...kit]);
    await use(f, I.BEAR_FUR, I.CLAY_HEAD);
    assert.equal(h.shown(f), null);
    assert.equal(told(f), "You do not have the required items to make a fur head. You need a clay head, some fur, a needle and some thread.");
    assert.equal(count(f, I.FUR_HEAD), 0);
  }
});

const KITS = () => [
  ["clay", 20, I.CLAY_HEAD, [I.SOFT_CLAY, I.KNIFE]],
  ["fur", 24, I.FUR_HEAD, [I.BEAR_FUR, I.CLAY_HEAD, I.NEEDLE, I.THREAD]],
  ["bloody", 28, I.BLOODY_HEAD, [I.RED_DYE, I.FUR_HEAD]],
];

test("one of each head at a time, and a new one destroys the one in the bank", async (t) => {
  for (const [name, stage, head, kit] of KITS()) {
    const f = actor(t, stage, [...kit, head]);
    await use(f, kit[0], kit[1]);
    assert.deepEqual([h.shown(f), told(f), count(f, head)], [null, `You already have a ${name} head.`, 1]);
    const bank = f.player.getBank(0);
    f.player.getInventory().deleteNumber(head, 1);
    bank.add(new core.Item(head, 1), false);
    await use(f, kit[0], kit[1]);
    await h.choose(f, "Yes.");
    assert.deepEqual([count(f, head), bank.getAmount(head)], [1, 0], name);
  }
});

test("raw meat on the fur head", async (t) => {
  for (const meat of [I.RAW_BEAR_MEAT, I.RAW_BEEF, I.RAW_CHICKEN]) {
    const f = actor(t, 24, [I.FUR_HEAD, meat]);
    await use(f, meat, I.FUR_HEAD);
    assert.equal(told(f), "Whatever you're trying to do here definitely won't work.");
    assert.deepEqual([count(f, meat), count(f, I.FUR_HEAD)], [1, 1]);
  }
});

test("a bent nail has live's line", async (t) => {
  const f = actor(t, 30, [I.BLOODY_HEAD, I.PLANK, I.PLANK, I.HAMMER, I.SAW]);
  f.player.getInventory().add(new core.Item(I.IRON_NAILS, 6), false);
  await h.clickObject(f, MOUNT, [1240, 3683]);
  t.mock.method(Math, "random", () => 0);
  await h.choose(f, "Yes.");
  h.ticks(f, 2);
  assert.deepEqual(f.messages.filter(({ text }) => /nail/.test(text)).map(({ text }) => text)[0], "You accidentally bend a nail.");
});

test("the hammer sounds at the start and with every second nail, but not with the last", async (t) => {
  const f = actor(t, 30, [I.BLOODY_HEAD, I.PLANK, I.PLANK, I.HAMMER, I.SAW]);
  f.player.getInventory().add(new core.Item(I.IRON_NAILS, 6), false);
  await h.clickObject(f, MOUNT, [1240, 3683]);
  t.mock.method(Math, "random", () => 0.99);
  const sounds = () => f.calls.filter((call) => call.name === "sendSoundEffect" && call.args[0] === 938).length;
  await h.choose(f, "Yes.");
  while (h.stage(f) === 30 && f.tick < 100) h.tick(f);
  assert.deepEqual([h.stage(f), count(f, I.IRON_NAILS), sounds()], [32, 0, 3]);
});

test("sculpting replaces the clicked clay and keeps the knife and spare clay", async (t) => {
  const f = actor(t, 18, [I.SOFT_CLAY, I.KNIFE, I.SOFT_CLAY]);
  await useSlots(f, 1, 2);
  await h.choose(f, "Yes.");
  assert.deepEqual([h.stage(f), slot(f, I.SOFT_CLAY), slot(f, I.KNIFE), slot(f, I.CLAY_HEAD)], [20, 0, 1, 2]);
});

for (const reversed of [false, true]) {
  test(`sewing uses the chosen wolf fur and leaves the bear fur (reversed=${reversed})`, async (t) => {
    const f = actor(t, 22, [I.BEAR_FUR, I.GREY_WOLF_FUR, I.CLAY_HEAD, I.NEEDLE, I.THREAD]);
    await useSlots(f, ...(reversed ? [1, 2] : [2, 1]));
    await h.choose(f, "Yes.");
    assert.deepEqual([h.stage(f), slot(f, I.BEAR_FUR), slot(f, I.GREY_WOLF_FUR), slot(f, I.FUR_HEAD)], [24, 0, -1, 2]);
  });
}

test("dyeing keeps the head in its slot even when dye comes first", async (t) => {
  const f = actor(t, 26, [I.RED_DYE, I.RED_DYE, I.FUR_HEAD]);
  await useSlots(f, 1, 2);
  await h.choose(f, "Yes.");
  assert.deepEqual([h.stage(f), slot(f, I.RED_DYE), slot(f, I.BLOODY_HEAD), count(f, I.RED_DYE)], [28, 0, 2, 1]);
});

test("losing the selected fur before Yes does not substitute another fur", async (t) => {
  const f = actor(t, 22, [I.BEAR_FUR, I.GREY_WOLF_FUR, I.CLAY_HEAD, I.COSTUME_NEEDLE]);
  await useSlots(f, 1, 2);
  f.player.getInventory().deleteAtSlot(1, 1);
  await h.choose(f, "Yes.");
  assert.deepEqual([h.stage(f), slot(f, I.BEAR_FUR), slot(f, I.CLAY_HEAD), count(f, I.FUR_HEAD)], [22, 0, 2, 0]);
});

test("dye slot 10 clears and the bloody head stays in slot 17 (c65e44a1 tick 5335)", async (t) => {
  const f = actor(t, 26, []);
  const inventory = f.player.getInventory();
  inventory.setItem(10, new core.Item(I.RED_DYE, 1));
  inventory.setItem(17, new core.Item(I.FUR_HEAD, 1));
  await useSlots(f, 10, 17);
  await h.choose(f, "Yes.");
  assert.deepEqual([slot(f, I.RED_DYE), slot(f, I.FUR_HEAD), slot(f, I.BLOODY_HEAD)], [-1, -1, 17]);
});
