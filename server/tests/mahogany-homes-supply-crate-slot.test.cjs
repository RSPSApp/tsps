// Run after `yarn build`: node --test tests/mahogany-homes-supply-crate-slot.test.cjs
// Which of two Mahogany Homes supply crates an Open spends, with client bytes.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

before(() => h.setup([[46, 52]]));
after(h.teardown);

const LOOT = ["cloth", "limestonebrick", "plank_mahogany", "plank_oak", "softclay", "steel_bar", "plank_teak"];
const obj = (name) => require("../plugins/skills/construction/Ids.Construction").obj(name);

/** Two crates in the first two slots and lobsters in the other 26. */
function actor(t) {
  const f = h.actor(t, { at: [2988, 3366, 0] }), pack = f.player.getInventory(), crate = obj("construction_supply_crate");
  for (let slot = 0; slot < 28; slot++) pack.setItem(slot, new h.core.Item(slot < 2 ? crate : h.core.ItemIdentifiers.LOBSTER, 1));
  assert.equal(h.core.CacheDefinitions.getItem(crate).inventoryActions[0], "Open");
  /** The client's second button op on the backpack: the item's first option. */
  const click = (slot) => {
    const bytes = Buffer.alloc(9);
    bytes[0] = 25;
    bytes.writeUInt32BE(149 << 16, 1);
    bytes.writeUInt16BE(slot, 5);
    bytes.writeUInt16BE(crate, 7);
    return bytes;
  };
  f.open = async (...slots) => {
    await f.connection.dispatch(decodeClientPackets(Buffer.concat(slots.map(click))));
    f.connection.processTurnPackets();
  };
  f.crates = () => [0, 1].filter((slot) => pack.getItems()[slot].getId() === crate);
  f.loot = () => LOOT.reduce((sum, name) => sum + pack.getAmount(h.core.ItemDefinition.forId(obj(name)).getNoteId()), 0);
  return f;
}

test("the crate that is clicked is the one that is opened", async (t) => {
  const f = actor(t);
  await f.open(1);
  assert.ok(f.loot() > 0);
  assert.deepEqual(f.crates(), [0]);
});

test("the second crate and then the first, clicked in one tick, are both opened", async (t) => {
  const f = actor(t);
  await f.open(1, 0);
  assert.deepEqual(f.crates(), []);
});

test("two clicks on one crate in one tick leave the other crate alone", async (t) => {
  const f = actor(t);
  await f.open(1, 1);
  assert.deepEqual(f.crates(), [0]);
});
