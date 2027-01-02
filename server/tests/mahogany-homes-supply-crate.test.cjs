// Run after `yarn build`: node --test tests/mahogany-homes-supply-crate.test.cjs
// Mahogany Homes' supply crate, opened from the pack with the client's own click.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { send } = require("./helpers/tears-of-guthix-interrupts.cjs");

before(() => h.setup([[46, 52]]));
after(h.teardown);

const LIMIT = 0x7fffffff;
// Wiki, Supply crate (Mahogany Homes): what it can hold, by the cache's names, always noted.
const LOOT = ["cloth", "limestonebrick", "plank_mahogany", "plank_oak", "softclay", "steel_bar", "plank_teak"];
const obj = (name) => require("../plugins/skills/construction/Ids.Construction").obj(name);
const note = (name) => h.core.ItemDefinition.forId(obj(name)).getNoteId();
const FULL = "You don't have enough inventory space to open that.";

function actor(t) {
  const f = h.actor(t, { at: [2988, 3366, 0] });
  f.pack = f.player.getInventory();
  f.crate = obj("construction_supply_crate");
  f.give = (id, amount = 1) => f.pack.add(new h.core.Item(id, amount), false);
  f.loot = () => LOOT.reduce((sum, name) => sum + f.pack.getAmount(note(name)), 0);
  f.open = async (slot) => {
    const op = [2, 3, 4, 6, 7][h.core.CacheDefinitions.getItem(f.crate).inventoryActions.indexOf("Open")];
    await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId: f.crate });
  };
  return f;
}

test("a crate whose loot could not join a stack at its limit stays in the pack", async (t) => {
  for (const name of LOOT) {
    const f = actor(t);
    f.give(f.crate);
    f.give(note(name), LIMIT);
    const random = t.mock.method(Math, "random", () => 0);
    for (let roll = 0; roll < 40; roll++) {
      random.mock.mockImplementation(() => roll / 40);
      await f.open(0);
    }
    random.mock.restore();
    assert.equal(f.pack.getAmount(f.crate), 1, `${name}: the crate is kept`);
    assert.equal(f.loot(), LIMIT, `${name}: and nothing is given`);
    assert.equal(f.messages.at(-1)?.text, FULL);
  }
});

test("a stack with just enough room takes the loot", async (t) => {
  const f = actor(t);
  f.give(f.crate);
  f.give(note("cloth"), LIMIT - 10); // 10 is the most cloth a crate holds
  const random = t.mock.method(Math, "random", () => 0); // the table's first row: 9 cloth
  await f.open(0);
  random.mock.restore();
  assert.equal(f.pack.getAmount(f.crate), 0);
  assert.equal(f.pack.getAmount(note("cloth")), LIMIT - 1);
});

test("with a full pack the loot takes the crate's slot, and each of two crates gives its own", async (t) => {
  const f = actor(t);
  f.give(f.crate);
  f.give(f.crate);
  while (f.pack.getFreeSlots()) f.give(h.core.ItemIdentifiers.LOBSTER);
  await f.open(0);
  assert.equal(f.pack.getAmount(f.crate), 1);
  const first = f.loot();
  assert.ok(first > 0, "the first crate's loot arrived");
  await f.open(f.pack.getSlotForItemId(f.crate));
  assert.equal(f.pack.getAmount(f.crate), 0);
  assert.ok(f.loot() > first, "and the second's");
  assert.equal(f.pack.getAmount(h.core.ItemIdentifiers.LOBSTER), 26);
});
