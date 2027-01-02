"use strict";

// Ordinary Rummages and Cleans that main pays in full: a check for the largest possible loot must not refuse them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Shared = require("../plugins/minigames/valetotems/Shared.ValeTotems");
const State = require("../plugins/minigames/valetotems/State.ValeTotems");

const MAX = 0x7fffffff;
const OPTION = { rummage: "19", clean: "19", hasty: "1f" };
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

function actor(t, ...pack) {
  const f = h.actor(t, { at: [1385, 3276, 0], stage: 70, attributes: { "account:onboarded": true } });
  for (const [id, amount] of pack) f.player.getInventory().adds(id, amount);
  h.ticks(f, 2);
  return f;
}

async function use(f, op, id) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item.getId() === id);
  const hex = (n) => n.toString(16).padStart(4, "0");
  await f.connection.dispatch(decodeClientPackets(Buffer.from(`${OPTION[op]}00950000${hex(slot)}${hex(id)}`, "hex")));
  h.ticks(f, 4);
}

for (const op of ["rummage", "hasty"]) {
  for (const free of [3, 2, 1]) {
    test(`${op} with ${free} free slot(s): loot that takes one slot is paid`, async (t) => {
      const f = actor(t, [loot, 150]), pack = f.player.getInventory();
      pack.adds(h.core.ItemIdentifiers.BUCKET, pack.getFreeSlots() - free);
      t.mock.method(Math, "random", () => 0.05); // 26 dirty arrowtips
      await use(f, op, loot);
      assert.deepEqual([held(f, loot), held(f, tips), State.researchPoints(f.player)], [50, 26, 1]);
    });
  }
}

test("clean with a full stack of an arrowhead that is not rolled: the others are paid", async (t) => {
  const heads = Object.keys(Shared.DATA.dirtyArrowtips.bands.at(-1).weights).map(Shared.obj);
  const f = actor(t, [tips, 60], [heads.at(-1), MAX]);
  t.mock.method(Math, "random", () => 0); // the band's first arrowhead each time
  await use(f, "clean", tips);
  assert.deepEqual([held(f, tips), held(f, heads[0]), held(f, heads.at(-1))], [10, 50, MAX]);
});
