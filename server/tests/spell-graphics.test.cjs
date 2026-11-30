// Run after `yarn build`: node --test tests/spell-graphics.test.cjs
// Stun's impact, Tele Block's projectiles and Magic Dart's cast graphic, as live (rsprox captures, Wiki).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
const { Projectile } = require("../dist/game/model/Projectile");
const { DamageFormulas } = require("../dist/game/content/combat/formula/DamageFormulas");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

const spotanim = (name) => CacheDefinitions.getSpotanimId(name);

/** The spotanim a spell's projectile travels as. */
function projectileOf(spell) {
  const original = Projectile.createProjectile;
  Projectile.createProjectile = (_source, _victim, id) => ({ id });
  try {
    return spell.castProjectile({}, {}).id;
  } finally {
    Projectile.createProjectile = original;
  }
}

test("a Stun that lands shows stunned, not Weaken's impact", () => {
  assert.equal(CombatSpells.STUN.endGraphic().getId(), spotanim("stunned"));
  assert.equal(CombatSpells.WEAKEN.endGraphic().getId(), spotanim("weaken_impact"));
});

test("Tele Block sends teleport_reverse when it lands and its old travel when it fails, once rolled", () => {
  assert.equal(CombatSpells.TELEBLOCK.castProjectile({}, {}), null, "nothing goes out before the roll");
  const sent = [];
  let splatless = 0;
  const original = Projectile.createProjectile;
  Projectile.createProjectile = (_source, _victim, id, ...shape) => ({ sendProjectile: () => sent.push([id, ...shape]) });
  try {
    for (const accurate of [true, false]) {
      CombatSpells.TELEBLOCK.onHitCalc({
        isAccurate: () => accurate,
        getAttacker: () => ({ isPlayer: () => true }),
        getTarget: () => ({}),
        getTotalDamage: () => 0,
        getSpellContext: () => null,
        withoutHitsplat: () => splatless++,
      });
    }
  } finally {
    Projectile.createProjectile = original;
  }
  // rsprox 1545: both fly from cycle 46 to 85 whatever the distance, heights 43 to 31.
  assert.deepEqual(sent, [[spotanim("teleport_reverse"), 46, 85, 43, 31], [spotanim("tele_block_travel_forfail"), 46, 85, 43, 31]]);
  assert.notEqual(sent[0][0], spotanim("ballista_special"));
  assert.equal(splatless, 2, "neither shows a hitsplat");
});

test("Magic Dart has no cast graphic", () => {
  assert.equal(CombatSpells.MAGIC_DART.startGraphic(), null);
  assert.equal(projectileOf(CombatSpells.MAGIC_DART), spotanim("slayer_magicdart_travel"));
});

// These legacy callers stored a height in a packed high word; Graphic takes an unpacked height.
// rsprox player casts: 92 for the standard spells. Ice Blitz's is captured at 124 (rsprox 227/01833, 227/01779).
for (const [name, [graphic, height]] of Object.entries({
  CRUMBLE_UNDEAD: ["crumbleundead_casting", 92], IBAN_BLAST: ["ibanblast_casting", 92],
  VULNERABILITY: ["vulnerability_casting", 92], ENFEEBLE: ["enfeeble_casting", 92],
  STUN: ["stun_casting", 92], ICE_BLITZ: ["ice_burst_travel", 124],
})) test(`${name} starts its caster graphic at height${height} with zero delay`, (t) => {
  const played = [];
  const caster = {
    isNpc: () => false, isPlayer: () => true,
    getAsPlayer: () => ({ getEquipment: () => ({ hasStaffEquipped: () => false }) }),
    performAnimation() {}, performGraphic: (graphic) => played.push(graphic),
  };
  const spell = CombatSpells[name];
  t.mock.method(spell, "castProjectile", () => null);
  spell.startCast(caster, {});
  assert.equal(played.length, 1);
  assert.equal(played[0].getId(), spotanim(graphic));
  assert.equal(played[0].getHeight(), height);
  assert.equal(played[0].getDelay(), 0);
});

// rsprox player casts (every sampled send): 92 for the standard spells, 120 for the binds.
for (const [height, names] of Object.entries({
  92: ["WIND_STRIKE", "WATER_STRIKE", "EARTH_STRIKE", "FIRE_STRIKE", "WIND_BOLT", "WATER_BOLT", "EARTH_BOLT",
    "FIRE_BOLT", "WIND_BLAST", "WATER_BLAST", "EARTH_BLAST", "FIRE_BLAST", "WIND_WAVE", "WATER_WAVE", "EARTH_WAVE",
    "FIRE_WAVE", "WIND_SURGE", "WATER_SURGE", "EARTH_SURGE", "FIRE_SURGE", "CONFUSE", "WEAKEN", "CURSE"],
  120: ["BIND", "SNARE", "ENTANGLE"],
})) test(`spell cast graphics play at the recorded height ${height}`, () => {
  for (const name of names) {
    const graphic = CombatSpells[name].startGraphic();
    assert.deepEqual([graphic.getHeight(), graphic.getDelay()], [Number(height), 0], name);
  }
});

test("Tele Block declares no damage, so a player's cast cannot default to 1", () => {
  assert.equal(CombatSpells.TELEBLOCK.maximumHit(), 0);
  assert.deepEqual(DamageFormulas.getMagicHitBounds({}, CombatSpells.TELEBLOCK), { minimum: 0, maximum: 0 });
});

// rsprox revs 234-241: firewave_impact (157) lands at height 124 in 1,281 of 1,837 sends and failedspell_impact
// (85) in 20,968 of 21,082 (e.g. rsprox_transcripts/237/03994.txt tick 1629, 236/03935.txt tick 1766); the rest
// are per-target heights.
test("Fire Wave's impact and the splash land at the recorded height 124", () => {
  const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");
  assert.deepEqual([CombatSpells.FIRE_WAVE.endGraphic().getId(), CombatSpells.FIRE_WAVE.endGraphic().getHeight()], [spotanim("firewave_impact"), 124]);
  assert.deepEqual([MagicCombatMethod.SPLASH_GRAPHIC.getId(), MagicCombatMethod.SPLASH_GRAPHIC.getHeight(), MagicCombatMethod.SPLASH_GRAPHIC.getDelay()],
    [spotanim("failedspell_impact"), 124, 0]);
});
