// Run after `yarn build`: node --test tests/death-on-the-isle-icon-full-bag.test.cjs
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/death-on-the-isle.cjs");
const { h, assert, actor } = X;

let core;
before(async () => { ({ core } = await X.setup()); });
after(h.teardown);

const ICON = 29897;
const onFloor = (f, id) => core.ItemOnGroundManager.ownedBy(f.player.getUsername())
  .filter((ground) => ground.getItem().getId() === id)
  .reduce((sum, ground) => sum + ground.getItem().getAmount(), 0);

test("Death on the Isle: searching the fountain with a full inventory leaves the icon by the player", async (t) => {
  const f = actor(t, { stage: 50 });
  for (let slot = 0; slot < 28; slot++) {
    f.player.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.LOBSTER, 1));
  }
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  h.PM.emitCustomEvent("npc-dialogue:action", {
    player: f.player,
    stepId: "1XIQ80",
    pages: [{ page: "Death on the Isle" }],
  });
  h.ticks(f, 1);
  const held = f.player.getInventory().getAmount(ICON);
  assert.equal(held + onFloor(f, ICON), 1, `held ${held}, on floor ${onFloor(f, ICON)}`);
});
