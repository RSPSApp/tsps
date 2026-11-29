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
  RegionManager: { blocked: () => false },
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
    return { isRegistered: () => true, getHitpoints: () => 10 };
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
