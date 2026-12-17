// Run with: node --test server/tests/fossil-wyverns.test.cjs
// The Fossil Island wyverns' max hits, attack choice and icy breath table (Wiki Spitting_Wyvern,
// Taloned_Wyvern, Long-tailed_Wyvern, Ancient_Wyvern, Fossil_Island_Wyverns/Strategies, Dragonfire).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { _test } = require("../plugins/bosses/FossilWyverns.plugin");
const IcyBreath = require("../plugins/bosses/wyvern/IcyBreath.Wyvern");

const { chooseAttack, Attack, WYVERNS } = _test;
const ROLLS = Array.from({ length: 100 }, (_, i) => i / 100);

test("Wiki infobox max hits per wyvern", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(WYVERNS).map(([name, w]) => [name, [w.melee, w.ranged, w.breath]])),
    { spitting: [9, 8, 50], taloned: [12, 10, 55], longTailed: [13, 10, 50], ancient: [16, 10, 44] },
  );
});

test("only the spitting wyvern's ranged attack can be prayed against", () => {
  assert.equal(WYVERNS.spitting.typeless, false);
  for (const name of ["taloned", "longTailed", "ancient"]) assert.equal(WYVERNS[name].typeless, true, name);
});

test("icy breath: each wyvern's own maximum bare, 20 with Protect from Magic, 10 with a shield", () => {
  for (const { breath } of Object.values(WYVERNS)) {
    assert.equal(IcyBreath.breathMax(breath, { shield: false, prayer: false }), breath);
    assert.equal(IcyBreath.breathMax(breath, { shield: false, prayer: true }), 20);
    assert.equal(IcyBreath.breathMax(breath, { shield: true, prayer: false }), 10);
    assert.equal(IcyBreath.breathMax(breath, { shield: true, prayer: true }), 10);
  }
  assert.ok(!IcyBreath.BREATH_SHIELDS.has("Anti-dragon shield"));
});

test("no melee without melee reach", () => {
  for (const wyvern of Object.values(WYVERNS)) {
    for (const roll of ROLLS) assert.notEqual(chooseAttack(wyvern, false, roll), Attack.MELEE);
  }
});

test("spitting and long-tailed wyverns keep their ranged attack for targets out of melee range", () => {
  for (const wyvern of [WYVERNS.spitting, WYVERNS.longTailed]) {
    for (const roll of ROLLS) assert.notEqual(chooseAttack(wyvern, true, roll), Attack.RANGED);
    assert.equal(chooseAttack(wyvern, false, 0.1), Attack.RANGED);
  }
});

test("taloned and ancient wyverns use the typeless attack at any distance, less often in melee range", () => {
  for (const wyvern of [WYVERNS.taloned, WYVERNS.ancient]) {
    const inMelee = ROLLS.filter((roll) => chooseAttack(wyvern, true, roll) === Attack.RANGED).length;
    const outside = ROLLS.filter((roll) => chooseAttack(wyvern, false, roll) === Attack.RANGED).length;
    assert.ok(inMelee > 0 && inMelee < outside);
  }
});

test("every wyvern breathes both in and out of melee range", () => {
  for (const wyvern of Object.values(WYVERNS)) {
    assert.equal(chooseAttack(wyvern, true, 0.99), Attack.BREATH);
    assert.equal(chooseAttack(wyvern, false, 0.99), Attack.BREATH);
  }
});
