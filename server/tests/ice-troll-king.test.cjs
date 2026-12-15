// Run with: node --test server/tests/ice-troll-king.test.cjs
// The Ice Troll King's attack choice and max hits (Wiki Ice_Troll_King, The_Fremennik_Isles).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { _test } = require("../plugins/bosses/IceTrollKing.plugin");

const { chooseAttack, rangedMaxHit, specialNegated, Attack, MAX_HIT } = _test;
const NEITIZNOT_SHIELD = 10826;

test("max hits are the Wiki's: 21 melee, 11 Magic, 7 Ranged, 16 special", () => {
  assert.deepEqual({ ...MAX_HIT }, { melee: 21, magic: 11, ranged: 7, rangedShielded: 2, special: 16 });
});

test("from afar he only throws rocks", () => {
  for (const roll of [0, 0.3, 0.6, 0.99]) {
    assert.equal(chooseAttack(false, false, roll), Attack.RANGED);
    assert.equal(chooseAttack(false, true, roll), Attack.RANGED);
  }
});

test("up close he uses every attack, and only the knockback against Protect from Melee", () => {
  const seen = new Set([0, 0.25, 0.5, 0.75, 0.99].map((roll) => chooseAttack(true, false, roll)));
  assert.deepEqual([...seen].sort(), [Attack.MAGIC, Attack.MELEE, Attack.RANGED, Attack.SPECIAL].sort());
  for (const roll of [0, 0.5, 0.99]) assert.equal(chooseAttack(true, true, roll), Attack.SPECIAL);
});

test("a Neitiznot shield cuts his Ranged max hit from 7 to 2", () => {
  assert.equal(rangedMaxHit(NEITIZNOT_SHIELD, NEITIZNOT_SHIELD), 2);
  assert.equal(rangedMaxHit(-1, NEITIZNOT_SHIELD), 7);
  assert.equal(rangedMaxHit(1540, NEITIZNOT_SHIELD), 7);
});

test("Protect from Magic or Missiles negates the knockback", () => {
  assert.equal(specialNegated(true, false), true);
  assert.equal(specialNegated(false, true), true);
  assert.equal(specialNegated(false, false), false);
});

test("a Neitiznot shield caps thrower and female ice troll rocks at 2, at the roll (#6715 item 6)", () => {
  const core = { ItemIdentifiers: { NEITIZNOT_SHIELD } };
  const modify = _test.shieldedRockMaxHit(core);
  const maxHit = (name, max, shield = NEITIZNOT_SHIELD, isNpc = true) => modify(
    { isNpc: () => isNpc, getAsNpc: () => ({ getDefinition: () => ({ getName: () => name }) }) },
    { isPlayer: () => true, getEquipment: () => ({ get: () => ({ getId: () => shield }) }) },
    max);
  for (const name of ["Ice troll female", "Frenzied ice troll female", "Thrower troll", "Thrower Troll"]) {
    assert.equal(maxHit(name, 6), 2, name);
  }
  assert.equal(maxHit("Thrower troll", 10), 2, "Trollheim's 0-10 roll");
  assert.equal(maxHit("Thrower troll", 6, -1), null, "no shield");
  assert.equal(maxHit("Mountain troll", 6), null, "other trolls");
  assert.equal(maxHit("Ice troll female", 1), 1, "never raised");
});
