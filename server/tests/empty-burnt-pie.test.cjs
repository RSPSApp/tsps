// Run after `yarn build`: node --test tests/empty-burnt-pie.test.cjs
// "Empty Dish" on a burnt pie leaves the pie dish in its slot with a spam line and no sound (rsprox.com
// 59b9a591b952437e98783e98c154aecb, tick 432). It did nothing. Real plugins, a real Player, the client's own click.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [3222, 3218, 0];
before(() => h.setup([AT]));
after(() => h.teardown());

test("Empty Dish on a burnt pie leaves the pie dish in the same slot", (t) => {
  const { core, PM } = h;
  const I = core.ItemIdentifiers;
  const { player } = h.actor(t, { at: AT, done: [] });
  const inventory = player.getInventory();
  inventory.setItem(3, new core.Item(I.BURNT_PIE, 1));
  inventory.setItem(5, new core.Item(I.BURNT_PIE, 1));
  const typed = t.mock.method(player.getPacketSender(), "sendTypedMessage");
  const sounds = t.mock.method(core.Sounds, "sendSound", () => {});
  const option = "Empty Dish";
  const handled = PM.emitItemAction({
    player, item: inventory.getItems()[5], interfaceId: core.CacheDefinitions.getComponentId("inventory:items"), itemId: I.BURNT_PIE,
    slot: 5, clickType: core.CacheDefinitions.getItem(I.BURNT_PIE).inventoryActions.indexOf(option) + 1, option, handled: false,
  });
  assert.equal(handled, true);
  assert.equal(inventory.getItems()[5]?.getId(), I.PIE_DISH);
  assert.equal(inventory.getItems()[3]?.getId(), I.BURNT_PIE, "only the clicked pie");
  assert.deepEqual(typed.mock.calls.map((call) => call.arguments), [[core.ChatType.SPAM, "You remove the burnt pie from the pie dish."]]);
  assert.equal(sounds.mock.callCount(), 0);
});
