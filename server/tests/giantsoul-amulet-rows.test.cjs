// Run after `yarn build`: node --test tests/giantsoul-amulet-rows.test.cjs
// The rows under a giantsoul amulet's Rub (the cache's submenu, on the Wiki "Rub (Bryophyta, Obor, Branda and Eldric)"): each goes
// straight to its lair, and Rub itself still asks. The client's own packets, every plugin loaded.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { CHARGES_META_KEY } = require("../plugins/items/GiantsoulAmulet.plugin");

const CHARGED = 30638, EMPTY = "You have no remaining charges in your Giantsoul amulet.";
const ROWS = [["Bryophyta", [3174, 9900]], ["Obor", [3095, 9833]], ["Branda and Eldric", [2950, 9574]]];
const HOME = [3222, 3218];

async function carrying(t, charges, setup = {}) {
  const s = await scenario(t, { at: HOME, inventory: ["Giantsoul amulet"], ...setup });
  const amulet = s.player.getInventory().getItems().find((item) => item.getId() === CHARGED);
  if (charges) amulet.setMetaValue(CHARGES_META_KEY, charges);
  s.sdk.client.read.getInventory();
  await s.ticks(1);
  const { read, write } = s.sdk.client;
  const slot = read.getInventory().find((item) => item.id === CHARGED).slot;
  const at = () => [s.player.getLocation().getX(), s.player.getLocation().getY()];
  return { ...s, at, amulet, row: (name) => write.useItemSubOption(slot, "Rub", name), rub: () => write.useItem(slot, "Rub"), read, write };
}

for (const [row, lair] of ROWS) {
  test(`Rub > ${row} teleports there without asking, for one charge`, async (t) => {
    const s = await carrying(t, 5);
    s.row(row);
    await s.ticks(1);
    assert.equal(s.read.getDialog(), null, "no menu");
    await s.ticks(6);
    assert.deepEqual(s.at(), lair);
    assert.equal(s.amulet.getMetaValue(CHARGES_META_KEY), 4);
  });
}

test("two clicks on a row in one tick spend one charge", async (t) => {
  const s = await carrying(t, 5);
  s.row("Obor");
  s.row("Obor");
  await s.ticks(8);
  assert.deepEqual(s.at(), ROWS[1][1]);
  assert.equal(s.amulet.getMetaValue(CHARGES_META_KEY), 4);
});

test("a row of an amulet without charges only says so", async (t) => {
  const s = await carrying(t, 0);
  s.row("Obor");
  await s.ticks(7);
  assert.deepEqual(s.at(), HOME);
  assert.ok(s.read.getChat().some((entry) => (entry.message ?? entry.text) === EMPTY));
});

test("Rub itself still asks where to", async (t) => {
  const s = await carrying(t, 5);
  s.rub();
  await s.ticks(2);
  assert.deepEqual(s.read.getDialog()?.options, ["Bryophyta's lair", "Obor's lair", "Branda and Eldric's lair", "Nowhere"]);
  assert.deepEqual(s.at(), HOME);
});
