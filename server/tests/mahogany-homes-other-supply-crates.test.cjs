// Run after `yarn build`: node --test tests/mahogany-homes-other-supply-crates.test.cjs
// Three items are named "Supply crate". Only Mahogany Homes' own gives its loot; opened with client bytes.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

before(() => h.setup([[46, 52], [49, 56]]));
after(h.teardown);

const Ids = () => h.core.ItemIdentifiers;
const LOBSTERS = 5;

/** A player with lobsters, and the crate after them. */
function actor(t, crate) {
  const f = h.actor(t, { at: [2988, 3366, 0] });
  const pack = f.player.getInventory();
  for (let slot = 0; slot < LOBSTERS; slot++) pack.setItem(slot, new h.core.Item(Ids().LOBSTER, 1));
  pack.setItem(LOBSTERS, new h.core.Item(crate, 1));
  return f;
}

const held = ({ player }) => player.getInventory().getItems().map((item) => (item?.getId() > 0 ? [item.getId(), item.getAmount()] : null));

/** The client's second button op on the backpack: the item's first option. */
async function open(f, slot) {
  const item = f.player.getInventory().getItems()[slot].getId();
  assert.equal(h.core.CacheDefinitions.getItem(item).inventoryActions[0], "Open");
  const bytes = Buffer.alloc(9);
  bytes[0] = 25;
  bytes.writeUInt32BE(149 << 16, 1);
  bytes.writeUInt16BE(slot, 5);
  bytes.writeUInt16BE(item, 7);
  await f.connection.dispatch(decodeClientPackets(bytes));
  f.connection.processTurnPackets();
}

for (const [name, key] of [["Wintertodt's old crate", "SUPPLY_CRATE"], ["Pete Kayer's crate outside his challenge", "SUPPLY_CRATE_3"]]) {
  test(`${name} keeps its place and gives no Mahogany Homes loot`, async (t) => {
    const f = actor(t, Ids()[key]), before = held(f);
    await open(f, LOBSTERS);
    assert.deepEqual(held(f), before);
    assert.deepEqual(f.messages, []);
  });
}

test("Pete Kayer's crate refills the food in his challenge", async (t) => {
  const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
  const Combo = require("../plugins/minigames/petekayer/Combo.PeteKayer");
  const { row } = require("../plugins/minigames/petekayer/Common.PeteKayer");
  const f = h.actor(t, { at: [3139, 3631, 0] });
  t.after(() => Session.end(f.player));
  assert.ok(Session.start(f.player, row(Combo.NAME), Combo.begin));
  f.player.setNeedsPlacement(false);
  const kit = held(f), crate = kit.findIndex((item) => item?.[0] === Ids().SUPPLY_CRATE_3);
  f.player.getInventory().setItem(0, new h.core.Item(-1, 0));
  await open(f, crate);
  assert.deepEqual(held(f), kit);
});

test("Mahogany Homes' crate is spent for its loot, in the first empty slot", async (t) => {
  const f = actor(t, Ids().SUPPLY_CRATE_2), pack = f.player.getInventory();
  pack.setItem(1, new h.core.Item(-1, 0));
  const cloth = h.core.ItemDefinition.forId(Ids().BOLT_OF_CLOTH).getNoteId();
  t.mock.method(Math, "random", () => 0); // the table's first row
  await open(f, LOBSTERS);
  assert.deepEqual(held(f)[1], [cloth, 9]);
  assert.equal(held(f)[LOBSTERS], null);
});
