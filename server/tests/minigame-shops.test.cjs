// Run after `npx tsc --build`: node --test tests/minigame-shops.test.cjs
//
// Shops stay shut in Last Man Standing while the player's own things are held, and in the Gauntlet from the entry until
// they are back. Castle Wars' own check is in castlewars-supplies.test.cjs. Real plugins, shops, Player and commands.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");

const GENERAL_STORE = 1001;

before(async () => {
  await h.setup([[3165, 3487]]);
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
});
after(() => h.teardown());

function command(f, name) {
  f.player.needsPlacement = false;
  h.PM.emitCommand({ player: f.player, command: name, raw: name, base: name, parts: [name], handled: false });
}

/** Which of ::shops and a shop opened directly the player gets. */
function opens(f) {
  const open = [];
  const { player } = f;
  player.getPacketSender().sendInterfaceRemoval();
  command(f, "shops");
  if (ShopManager.isOpen(player)) open.push("::shops");
  player.getPacketSender().sendInterfaceRemoval();
  ShopManager.open(player, GENERAL_STORE);
  if (ShopManager.isOpen(player)) open.push("shop");
  player.getPacketSender().sendInterfaceRemoval();
  return open;
}

test(`Last Man Standing: shops stay shut while the own things are held`, (t) => {
  const f = h.actor(t, { at: [3165, 3487, 0], done: [] });
  h.tick(f);
  const Stash = require("../plugins/minigames/lms/Stash.LastManStanding");
  const Loadouts = require("../plugins/minigames/lms/Loadouts.LastManStanding");
  assert.deepEqual(opens(f), ["::shops", "shop"], "before");
  Stash.save(f.player);
  Loadouts.equip(f.player, 0);
  assert.deepEqual(opens(f), [], "while held");
  Stash.restore(f.player);
  assert.deepEqual(opens(f), ["::shops", "shop"], "after");
});

test("Last Man Standing: a shop that stays shut changes nothing in the inventory", (t) => {
  const f = h.actor(t, { at: [3165, 3487, 0], done: [] });
  h.tick(f);
  const Stash = require("../plugins/minigames/lms/Stash.LastManStanding");
  const Loadouts = require("../plugins/minigames/lms/Loadouts.LastManStanding");
  Stash.save(f.player);
  Loadouts.equip(f.player, 1);
  const before = f.player.getInventory().getItems().filter((item) => item?.getId() > 0).length;
  assert.equal(ShopManager.open(f.player, GENERAL_STORE), true);
  assert.equal(ShopManager.isOpen(f.player), false);
  assert.equal(ShopManager.handleItemContainerAction(f.player, { kind: "buy_sell", containerId: ShopManager.INVENTORY_INTERFACE_ID, slot: 0, itemId: 1, amount: 1 }), false);
  assert.equal(f.player.getInventory().getItems().filter((item) => item?.getId() > 0).length, before);
  Stash.restore(f.player);
});

test("Gauntlet: shops stay shut from the entry until the player's own things are back", (t) => {
  const f = h.actor(t, { at: [3165, 3487, 0], done: [] });
  h.tick(f);
  const Equipment = require("../plugins/minigames/gauntlet/Equipment.Gauntlet");
  assert.deepEqual(opens(f), ["::shops", "shop"], "before");
  f.player.setAttribute(Equipment.ESCROW_ATTRIBUTE, { version: 1, stored: true, inventory: [], equipment: [] });
  assert.deepEqual(opens(f), [], "with their things stored");
  f.player.setAttribute(Equipment.ESCROW_ATTRIBUTE, null);
  assert.deepEqual(opens(f), ["::shops", "shop"], "after");
});
