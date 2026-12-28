// Run after `yarn build`: node --test tests/moons-of-peril-death-supplies.test.cjs
//
// A death in Neypotzli, on the real death task and grave (rsprox 237/01104: tick 23713 the death, 23867 the grave).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BREAM = 29217;
const ESSENCE = 29087;
const MOONLIGHT = [29080, 29082];
const VIAL_OF_WATER = 227;
const PRAYER_RESTORE = 2434;
const IRON_ARROW = 884;
const VALUABLES = [4151, 1319, 4587]; // Abyssal whip, rune 2h sword, dragon scimitar: the three kept

before(() => h.setup([[1485, 9631], [1440, 9626], [3222, 3218]]));
after(() => h.teardown());

test("a death in Neypotzli takes its food, essence and potions; the rest is lost as usual", (t) => {
  const f = h.actor(t, { at: [1485, 9631, 0], done: [], items: [
    BREAM, BREAM, ESSENCE, ...MOONLIGHT, PRAYER_RESTORE, IRON_ARROW, ...VALUABLES,
  ] });
  f.player.setHitpoints(0);
  h.ticks(f, 15);
  const ids = (items) => (items ?? []).map((item) => item.getId?.() ?? item.id);
  const pack = ids(f.player.getInventory().getValidItems());
  const grave = ids(f.player.getAttribute("gravestones:grave")?.items);
  const floor = ids(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((ground) => ground.getItem()));
  for (const id of [BREAM, ESSENCE, ...MOONLIGHT, VIAL_OF_WATER]) {
    assert.equal([...pack, ...grave, ...floor].includes(id), false, `item ${id}`);
  }
  for (const id of VALUABLES) assert.equal(pack.includes(id), true, `kept ${id}`);
  assert.equal(floor.includes(PRAYER_RESTORE), true, "the prayer restore falls where the player died");
  assert.equal(grave.includes(IRON_ARROW), true, "the arrows go to the grave");
});
