// Run after `npx tsc --build`: node --test tests/pvp-arena-shops.test.cjs
//
// Shops stay shut in a PvP Arena duel, like the Grand Exchange, and open again after it. Real plugins, cache, shops,
// Player and commands.
require("./helpers/with-hub-plugins.cjs")("interface/CustomShops");
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");

const FOOD_SHOP = 2;
const duel = (unit) => require(`../plugins/minigames/duelarena/${unit}.DuelArena`);

before(async () => {
  await h.setup([[3366, 3270], [3165, 3487]]);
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
  ShopManager.open(player, FOOD_SHOP);
  if (ShopManager.isOpen(player)) open.push("shop");
  player.getPacketSender().sendInterfaceRemoval();
  return open;
}

for (const kind of ["unranked", "ranked"]) {
  test(`${kind}: shops stay shut from the arrival until each player is out`, (t) => {
    const fs = [[3366, 3270, 0], [3367, 3270, 0]].map((at) => h.actor(t, { at, done: [] }));
    const [winner, loser] = fs;
    for (const f of fs) {
      h.tick(f);
      assert.deepEqual(opens(f), ["::shops", "shop"], "before");
      command(f, "shops");
      assert.equal(ShopManager.isOpen(f.player), true);
    }
    const { RANKED_PARTICIPATION_ATTRIBUTE: participation, RANKED_WINS_ATTRIBUTE: wins } = duel("Common");
    const mode = kind === "ranked" ? { label: "Ranked", participation, wins } : undefined;
    const fight = duel("Battle").start(fs.map((f) => f.player), 1, mode);
    for (const f of fs) {
      assert.equal(ShopManager.isOpen(f.player), false, "one left open closes as the duel starts");
      f.messages.length = 0;
      assert.deepEqual(opens(f), [], "countdown");
      assert.equal(f.messages.at(-1).text, "You can't open shops here.");
    }
    h.ticks(winner, 25);
    assert.equal(fight.begun, true);
    for (const f of fs) assert.deepEqual(opens(f), [], "fight");

    fight.dyingStarts(loser.player);
    fight.died(loser.player);
    for (const f of fs) assert.deepEqual(opens(f), [], "decided, both still inside");
    for (const f of fs) {
      fight.portal(f.player);
      h.ticks(f, 2);
      assert.deepEqual(opens(f), ["::shops", "shop"], "after");
    }
  });
}
