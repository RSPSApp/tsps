// Run without a build: node --test tests/bryophyta-giant-lair.test.cjs
// Bryophyta's fight rules: growthlings only below 75% hitpoints, and a pruned one costs no attack delay.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Bryophyta = require("../plugins/bosses/giantlairs/Bryophyta.GiantLairs");
const Common = require("../plugins/bosses/giantlairs/Common.GiantLairs");

class Location {
  constructor(x, y, z) { this.x = x; this.y = y; this.z = z; }
  getX() { return this.x; }
  getY() { return this.y; }
  getZ() { return this.z; }
}

class CombatMethod {}
class Item {}

const core = {
  Animation: class { constructor(id) { this.id = id; } },
  CombatMethod,
  CombatType: { MELEE: 0, MAGIC: 2 },
  PendingHit: class {},
  CombatFactory: {},
  Graphic: class {},
  Projectile: {},
  Item,
  Location,
  WorldDefinition: { isMembersWorld: () => true },
  RegionManager: { canMoveIsBlocked: () => true },
  World: { getProcessCycle: () => 1000 },
  Equipment: { WEAPON_SLOT: 3 },
  ItemDefinition: { forId: (id) => ({ getName: () => (id === 1351 ? "Bronze axe" : id === 7409 ? "Magic secateurs" : "Abyssal whip") }) },
};

const api = {
  core,
  registerNpcCombatMethodProvider() {},
  onNpcHitModify() {},
  onPlayerDealtDamage() {},
  onObjectInteraction() {},
};
Common.init(api);
Bryophyta(api);

const GROWTHLING = 8194;

function playerWith(weaponId) {
  let delay = 99;
  const player = {
    isPlayer: () => true,
    getEquipment: () => ({ getItems: () => { const items = []; items[3] = { getId: () => weaponId }; return items; } }),
    getCombat: () => ({ setAttackDelay: (value) => { delay = value; } }),
    delay: () => delay,
  };
  return player;
}

test("a growthling pruned with an axe or secateurs costs no attack delay", () => {
  for (const weapon of [1351, 7409]) {
    const player = playerWith(weapon);
    Bryophyta.removePruneDelay({ player, target: { getId: () => GROWTHLING } });
    assert.equal(player.delay(), 0, `weapon ${weapon}`);
  }
  const whip = playerWith(4151);
  Bryophyta.removePruneDelay({ player: whip, target: { getId: () => GROWTHLING } });
  assert.equal(whip.delay(), 99, "a non-axe leaves the attack delay alone");
  const boss = playerWith(1351);
  Bryophyta.removePruneDelay({ player: boss, target: { getId: () => 8195 } });
  assert.equal(boss.delay(), 99, "only a growthling is pruned");
});

test("Bryophyta summons growthlings only after losing a quarter of her hitpoints", () => {
  let spawned = 0;
  api.spawnNpc = () => {
    spawned++;
    return { isRegistered: () => true, getHitpoints: () => 10, getCombat: () => ({ attack() {} }) };
  };
  const session = { area: { add() {} }, bryophyta: { growthlings: [], lastSummon: -Infinity } };
  const npc = (hitpoints) => ({
    __giantLair: session,
    getHitpoints: () => hitpoints,
    getMaxHitpoints: () => 100,
    getLocation: () => new Location(3220, 9933, 0),
  });
  const realRandom = Math.random;
  Math.random = () => 0; // the 1/5 roll always succeeds
  try {
    Bryophyta.maybeSummon(npc(100));
    assert.equal(spawned, 0, "above 75%: no summon even when the roll succeeds");
    Bryophyta.maybeSummon(npc(75));
    assert.equal(spawned, 3, "at 75%: one batch of three");
    Bryophyta.maybeSummon(npc(50));
    assert.equal(spawned, 3, "one live batch at a time");
  } finally {
    Math.random = realRandom;
  }
});

function bossFixture(hitpoints) {
  let spawned = 0;
  const session = { area: { add() {} }, bryophyta: { growthlings: [], lastSummon: -Infinity } };
  api.spawnNpc = () => {
    spawned++;
    return { isRegistered: () => true, getHitpoints: () => 10, getCombat: () => ({ attack() {} }) };
  };
  const boss = {
    __giantLair: session,
    getId: () => 8195,
    getHitpoints: () => hitpoints,
    getMaxHitpoints: () => 100,
    getLocation: () => new Location(3220, 9933, 0),
  };
  return { boss, spawned: () => spawned };
}

const splat = (damage) => ({ value: damage, getDamage() { return this.value; }, setDamage(value) { this.value = value; } });
const playerHit = (damages) => {
  const splats = damages.map(splat);
  return {
    getAttacker: () => ({ isPlayer: () => true }),
    getHits: () => splats,
    getTotalDamage: () => splats.reduce((sum, each) => sum + each.getDamage(), 0),
    updateTotalDamage() {},
    splats,
  };
};

test("a hit on her rolls the summon after that hit's damage", () => {
  const realRandom = Math.random;
  Math.random = () => 0;
  try {
    const above = bossFixture(100);
    Bryophyta.modifyHit({ npc: above.boss, hit: playerHit([10]) });
    assert.equal(above.spawned(), 0, "100 -> 90 stays above 75%");
    const below = bossFixture(80);
    Bryophyta.modifyHit({ npc: below.boss, hit: playerHit([10]) });
    assert.equal(below.spawned(), 3, "80 -> 70 crosses 75%");
  } finally {
    Math.random = realRandom;
  }
});

test("a summoning splat nullifies the rest of that hit", () => {
  const realRandom = Math.random;
  Math.random = () => 0;
  try {
    const fixture = bossFixture(80);
    const hit = playerHit([10, 20]);
    Bryophyta.modifyHit({ npc: fixture.boss, hit });
    assert.equal(fixture.spawned(), 3, "the first splat summons");
    assert.equal(hit.splats[1].getDamage(), 0, "the rest of the hit is nullified");
    assert.equal(hit.getTotalDamage(), 10, "only the summoning splat remains");
  } finally {
    Math.random = realRandom;
  }
});

test("her melee poisons on members' worlds only", (t) => {
  let members = false;
  let poisoned = 0;
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => members);
  core.CombatFactory.poisonEntity = () => { poisoned++; };
  t.mock.method(Math, "random", () => 0);
  const method = new (Bryophyta.defineBryophytaCombatMethod())();
  method.stance = core.CombatType.MELEE;
  const hit = { getTarget: () => ({ isPlayer: () => true }), getTotalDamage: () => 5 };
  method.handleAfterHitEffects(hit);
  assert.equal(poisoned, 0, "free world");
  members = true;
  method.handleAfterHitEffects(hit);
  assert.equal(poisoned, 1, "members' world");
});
