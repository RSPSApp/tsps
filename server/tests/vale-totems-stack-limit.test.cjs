"use strict";

// Vale offerings and dirty arrowtips turned into a stack near its limit, with the bytes a client sends:
// what does not fit may be refused or dropped, but never vanish after its cost was taken.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Shared = require("../plugins/minigames/valetotems/Shared.ValeTotems");
const State = require("../plugins/minigames/valetotems/State.ValeTotems");

const MAX = 0x7fffffff;
const AT = [1385, 3276, 0];
const TIPS_A_RUMMAGE = 26; // what the dice below give
const OPTION = { rummage: "19", clean: "19", hasty: "1f" }; // the second and the third option of an item in the pack
const option = (op, slot, id) => `${OPTION[op]}00950000${slot.toString(16).padStart(4, "0")}${id.toString(16).padStart(4, "0")}`;

let loot, tips;

before(async () => {
  h.key = "vale_totems";
  await h.setup([[1385, 3275]], { definitions: true });
  h.tick = h.worldTick;
  loot = Shared.obj("ent_totems_loot");
  tips = Shared.obj("dirty_arrowtips");
});
after(() => h.teardown());

const held = (f, id) => f.player.getInventory().getAmount(id);
/** In the pack and on the ground. */
const owned = (f, id) => held(f, id) + h.core.World.getItems()
  .filter((item) => item.getOwner() === f.player.getUsername() && item.getItem().getId() === id)
  .reduce((sum, item) => sum + item.getItem().getAmount(), 0);

function actor(t, ...pack) {
  const f = h.actor(t, { at: AT, stage: 70, attributes: { "account:onboarded": true } });
  for (const [id, amount] of pack) f.player.getInventory().adds(id, amount);
  h.ticks(f, 2);
  return f;
}

async function use(f, op, id) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item.getId() === id);
  await f.connection.dispatch(decodeClientPackets(Buffer.from(option(op, slot, id), "hex")));
  h.ticks(f, 8);
}

for (const op of ["rummage", "hasty"]) {
  for (const [name, stack] of [["with no such stack", 0], ["a stack ten short of its limit", MAX - 10], ["a full stack", MAX]]) {
    test(`${op}, ${name}: every rummage paid for gives its whole loot`, async (t) => {
      const f = actor(t, [loot, 300], ...(stack ? [[tips, stack]] : []));
      t.mock.method(Math, "random", () => 0.05); // no unique, then the table's dirty arrowtips, the fewest
      await use(f, op, loot);
      const rummages = (300 - held(f, loot)) / 100;
      if (!stack) assert.equal(rummages, 3);
      assert.equal(owned(f, tips) - stack, rummages * TIPS_A_RUMMAGE, `the tips of ${rummages} rummages`);
      assert.equal(State.researchPoints(f.player), rummages);
    });
  }
}

for (const [name, stack] of [["with no such stack", 0], ["a stack ten short of its limit", MAX - 10], ["a full stack", MAX]]) {
  test(`clean, ${name}: every arrowtip used gives an arrowhead`, async (t) => {
    const heads = Object.keys(Shared.DATA.dirtyArrowtips.bands.at(-1).weights).map(Shared.obj);
    const f = actor(t, [tips, 50], ...(stack ? heads.map((id) => [id, stack]) : []));
    t.mock.method(Math, "random", () => 0); // the band's first arrowhead each time
    const total = () => heads.reduce((sum, id) => sum + owned(f, id), 0), was = total();
    await use(f, "clean", tips);
    const used = 50 - held(f, tips);
    if (!stack) assert.equal(used, 50);
    assert.equal(total() - was, used, `the arrowheads of ${used} arrowtips`);
  });
}

/** What lies on the floor of these tips. */
const floor = (f) => h.core.World.getItems().filter((item) => item.getOwner() === f.player.getUsername() && item.getItem().getId() === tips && !item.isPendingRemoval());

test("rummage, a full stack: the tips lie at the player's feet, theirs alone for 100 ticks, gone at 300", async (t) => {
  const f = actor(t, [loot, 100], [tips, MAX]), { World, ItemOnGroundManager } = h.core;
  t.mock.method(Math, "random", () => 0.05);
  const slot = f.player.getInventory().getItems().findIndex((item) => item.getId() === loot);
  await f.connection.dispatch(decodeClientPackets(Buffer.from(option("rummage", slot, loot), "hex")));
  for (let i = 0; i < 4 && !floor(f).length; i++) h.tick(f);
  assert.deepEqual(floor(f).map((item) => [item.getItem().getAmount(), item.getPosition().getX(), item.getPosition().getY()]), [[TIPS_A_RUMMAGE, AT[0], AT[1]]]);
  const states = [];
  while (states.length < 310 && floor(f).length) {
    states.push(floor(f)[0].getState());
    World.processCycle++;
    ItemOnGroundManager.process();
  }
  assert.deepEqual([states.filter((state) => state === states[0]).length, states.length], [100, 300]);
});

for (const op of ["rummage", "hasty"]) {
  test(`${op}: roots with too few slots are refused as before, and nothing is taken`, async (t) => {
    const f = actor(t, [loot, 100]), pack = f.player.getInventory();
    pack.adds(h.core.ItemIdentifiers.BUCKET, pack.getFreeSlots() - 1);
    const { table } = Shared.DATA.loot, at = table.findIndex((entry) => entry.table === "roots");
    const before = table.slice(0, at).reduce((sum, entry) => sum + entry.weight, 0), total = table.reduce((sum, entry) => sum + entry.weight, 0);
    t.mock.method(Math, "random", () => (before + 12) / total); // the table's roots
    await use(f, op, loot);
    assert.deepEqual([held(f, loot), State.researchPoints(f.player)], [100, 0]);
    assert.ok(f.messages.some(({ text }) => text === "You don't have enough inventory space."));
  });
}
