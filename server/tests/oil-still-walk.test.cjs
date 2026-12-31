const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const STILL = { objectId: 22773, x: 2722, y: 5321 };
const OIL = "oil-lights:distilled-oil";
before(async () => h.setup([[STILL.x, STILL.y]], { definitions: true }));
after(h.teardown);

function approach(t) {
  const I = h.core.ItemIdentifiers;
  return h.actor(t, { at: [2722, 5317, 0], items: [I.EMPTY_OIL_LAMP], attributes: { [OIL]: "oil" } });
}

async function use(f) {
  await h.dispatch(f, { type: "item_on_object", ...STILL, itemId: h.core.ItemIdentifiers.EMPTY_OIL_LAMP,
    slot: 0, widgetId: 149 << 16 });
}

for (const reason of ["replacement", "teleport", "death", "logout"]) {
  test("Dorgesh-Kaan keeps the oil after " + reason + " during the walk", async t => {
    const f = approach(t);
    const { player } = f;
    const inv = player.getInventory();
    const I = h.core.ItemIdentifiers;
    await use(f);
    assert.equal(player.getAttribute(OIL), "oil");
    if (reason === "replacement") inv.setItem(0, new h.core.Item(I.EMPTY_OIL_LAMP, 1));
    if (reason === "teleport") player.moveTo(new h.core.Location(3222, 3218, 0));
    if (reason === "death") player.setHitpoints(0);
    if (reason === "logout") {
      player.requestLogout();
      h.core.World.process();
      assert.equal(player.isRegistered(), false);
    } else h.ticks(f, 10);
    assert.equal(player.getAttribute(OIL), "oil");
    assert.equal(inv.getItems()[0].getId(), I.EMPTY_OIL_LAMP);
    if (reason === "replacement") {
      await use(f);
      h.ticks(f, 10);
      assert.equal(inv.getItems()[0].getId(), I.OIL_LAMP);
      assert.equal(player.getAttribute(OIL), 0);
    }
  });
}

test("swapping the tar on the way to the still preserves the replacement stack", async t => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [2722, 5317, 0], items: [I.SWAMP_TAR] });
  const packet = { type: "item_on_object", ...STILL, itemId: I.SWAMP_TAR, slot: 0, widgetId: 149 << 16 };
  await h.dispatch(f, packet);
  const stack = new h.core.Item(I.SWAMP_TAR, 3);
  f.player.getInventory().setItem(0, stack);
  h.ticks(f, 10);
  assert.equal(f.player.getInventory().getAmount(I.SWAMP_TAR), 3);
  assert.ok(!f.player.getAttribute(OIL));
  await f.connection.dispatch([packet, packet]);
  h.ticks(f, 10);
  assert.equal(f.player.getInventory().getAmount(I.SWAMP_TAR), 2);
  assert.equal(f.player.getAttribute(OIL), "oil");
});

test("a called-off shutdown leaves the still usable", async t => {
  const f = approach(t);
  await use(f);
  h.PM.emitServerShutdown({});
  h.ticks(f, 10);
  assert.equal(f.player.getInventory().getItems()[0].getId(), h.core.ItemIdentifiers.OIL_LAMP);
  assert.equal(f.player.getAttribute(OIL), 0);
});
