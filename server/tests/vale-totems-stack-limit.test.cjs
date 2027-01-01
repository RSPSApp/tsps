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

const NO_ROOM = "You don't have enough inventory space.";
const said = (f, text) => f.messages.filter((message) => message.text === text).length;

for (const op of ["rummage", "hasty"]) {
  test(`${op}: refused before anything is taken or rolled, and room for the largest loot is enough`, async (t) => {
    const f = actor(t, [loot, 300], [tips, MAX - 31]);
    const dice = t.mock.method(Math, "random", () => 0.05);
    const loots = () => dice.mock.calls.filter((call) => /Loot\.ValeTotems/.test(call.stack.stack)).length;
    await use(f, op, loot);
    assert.deepEqual([held(f, loot), held(f, tips), State.researchPoints(f.player), loots(), said(f, NO_ROOM)], [300, MAX - 31, 0, 0, 1]);
    f.player.getInventory().deleteNumber(tips, 1); // room for 32, the most a roll gives
    await use(f, op, loot);
    assert.deepEqual([held(f, loot), held(f, tips), State.researchPoints(f.player)], [200, MAX - 32 + TIPS_A_RUMMAGE, 1]);
  });

  test(`${op}: three free slots are too few for four roots, four are enough`, async (t) => {
    const f = actor(t, [loot, 100]), pack = f.player.getInventory();
    pack.adds(h.core.ItemIdentifiers.BUCKET, pack.getFreeSlots() - 3);
    t.mock.method(Math, "random", () => 0.05);
    await use(f, op, loot);
    assert.deepEqual([held(f, loot), State.researchPoints(f.player), said(f, NO_ROOM)], [100, 0, 1]);
    pack.deleteNumber(h.core.ItemIdentifiers.BUCKET, 1);
    await use(f, op, loot);
    assert.deepEqual([held(f, loot), State.researchPoints(f.player)], [0, 1]);
  });
}

test("clean: room for exactly the click's arrowheads is enough", async (t) => {
  const heads = Object.keys(Shared.DATA.dirtyArrowtips.bands.at(-1).weights).map(Shared.obj);
  const f = actor(t, [tips, 60], ...heads.map((id) => [id, MAX - 49]));
  t.mock.method(Math, "random", () => 0);
  await use(f, "clean", tips);
  assert.deepEqual([held(f, tips), said(f, NO_ROOM)], [60, 1]);
  for (const id of heads) f.player.getInventory().deleteNumber(id, 1);
  await use(f, "clean", tips);
  assert.deepEqual([held(f, tips), held(f, heads[0])], [10, MAX]);
});
