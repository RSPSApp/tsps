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

// The live recordings: firebolt_impact at 124 in 135,591 of 135,598 sends on an NPC (e.g. rsprox 911572), stunned at 124 in a
// player's two casts on an NPC (2224) and all 1,071 sends on a player (801, 3299), ibanblast_impact at 124 on every NPC (900050,
// 911525), and entangle_impact at 100 in all 496 sends on an NPC (86, 92).
test("the standard spells' impacts land at the recorded height 124, five at their own", () => {
  const spells = ["STRIKE", "BOLT", "BLAST", "WAVE", "SURGE"].flatMap((tier) => ["WIND", "WATER", "EARTH", "FIRE"].map((e) => `${e}_${tier}`));
  for (const name of [...spells, "CONFUSE", "WEAKEN", "CURSE", "VULNERABILITY", "ENFEEBLE", "BIND", "SNARE", "CRUMBLE_UNDEAD",
    "STUN", "IBAN_BLAST", "MAGIC_DART"]) {
    const graphic = CombatSpells[name].endGraphic();
    assert.deepEqual([graphic.getHeight(), graphic.getDelay()], [124, 0], name);
  }
  // The rest of the book. Saradomin Strike: 472 sends (rsprox 1768, 911689); Claws of Guthix: 286 (3344, 4020); Flames of
  // Zamorak: 0 on every player and god mage (3344, 923493); Tele Block: 0 on a player (435, 437).
  for (const [name, height] of Object.entries({ ENTANGLE: 100, SARADOMIN_STRIKE: 128, CLAWS_OF_GUTHIX: 96, FLAMES_OF_ZAMORAK: 0, TELEBLOCK: 0 })) {
    const graphic = CombatSpells[name].endGraphic();
    assert.deepEqual([graphic.getHeight(), graphic.getDelay()], [height, 0], name);
  }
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

// rsprox 921463, 974431 (Chasm of Fire) and 900167 (Sailing): 248 on every black demon and 20 on every bull shark, for hits and splashes.
// The jungle demon (1443) has no height of its own: a player's bolts, blasts and splashes on it are at 124 (923545, 970099); the
// blasts at 200 there are the squad mage's, which Battle.MonkeyMadnessI.js sends itself.
test("a spell's impact and splash show at the monster's own recorded height, by either route", (t) => {
  const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { Location } = require("../dist/game/model/Location");
  for (const [npcId, expected] of [[5874, 248], [15194, 20], [1443, 124], [2025, 124]]) {
    const npc = NPC.create(npcId, new Location(3200, 3200));
    const shown = [];
    t.mock.method(npc, "performGraphic", (graphic) => shown.push([graphic.getId(), graphic.getHeight(), graphic.getDelay()]));
    for (const accurate of [true, false]) {
      const spell = CombatSpells.WATER_BOLT;
      const graphic = accurate ? spotanim("waterbolt_impact") : spotanim("failedspell_impact");
      const hit = (visual) => ({
        getAttacker: () => ({ getHitpoints: () => 10, isPlayer: () => false }), getTarget: () => npc, isAccurate: () => accurate,
        getTotalDamage: () => 0, getSpellContext: () => null, getQueuedImpact: () => ({ sound: true }),
        getSpell: () => ({
          getProjectileVisual: () => visual, endGraphic: () => spell.endGraphic(), getSpellbook: () => spell.getSpellbook(),
          impactSound: () => null, spellId: () => spell.spellId(), finishCast() {},
        }),
      });
      MagicCombatMethod.queueProjectileGraphic(hit({ endCycleOffset: 66, soundQueued: true })); // sent at the cast
      new MagicCombatMethod().handleAfterHitEffects(hit(null)); // sent at the landing
      assert.deepEqual(shown.splice(0), [[graphic, expected, 66], [graphic, expected, 0]], `${npcId}, accurate ${accurate}`);
    }
  }
});

/** The height a spell's impact and its splash show at on `target`. */
function landingHeights(spell, target) {
  const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");
  return [true, false].map((accurate) => MagicCombatMethod.landingGraphic(target, spell, accurate).getHeight());
}
const npcTarget = (id) => ({ isNpc: () => true, getAsNpc: () => ({ getId: () => id }) });
const playerTarget = { isNpc: () => false };

// rsprox 1718 and 3275: on the same giant rats and goblins a strike lands at 124, Confuse and Weaken at 200. Their
// splashes: Weaken's 3275 ticks 14218 and 14228, Confuse's 910454 (a necromancer).
test("Confuse and Weaken land and splash at 200 on a monster and at 124 on a player", () => {
  const heights = (name) => [npcTarget(2864), npcTarget(5874), playerTarget].map((target) => landingHeights(CombatSpells[name], target));
  for (const name of ["CONFUSE", "WEAKEN"]) assert.deepEqual(heights(name), [[200, 200], [248, 248], [124, 124]], name);
  for (const name of ["CURSE", "WIND_STRIKE"]) assert.deepEqual(heights(name), [[124, 124], [248, 248], [124, 124]], name);
});

// The splash is one graphic for the whole book, and every recorded one on these monsters is at their own height.
test("Entangle, the god spells and Tele Block splash at the monster's height and land at their own", () => {
  for (const [name, own] of Object.entries({ ENTANGLE: 100, SARADOMIN_STRIKE: 128, CLAWS_OF_GUTHIX: 96, FLAMES_OF_ZAMORAK: 0, TELEBLOCK: 0 })) {
    const heights = [5874, 15194, 2025].map((id) => landingHeights(CombatSpells[name], npcTarget(id)));
    assert.deepEqual(heights, [[own, 248], [own, 20], [own, 124]], name);
  }
});

// No recording has one of these on a black demon, a bull shark, an eagle ray or an osprey.
test("only standard-book spells take the monster's height, not an Ancient, Arceuus or powered staff's spell or a swapped impact", () => {
  const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");
  const { Graphic } = require("../dist/game/model/Graphic");
  for (const id of [5874, 15194, 15214, 15222]) {
    for (const name of ["SMOKE_RUSH", "SMOKE_BURST", "SMOKE_BLITZ", "SMOKE_BARRAGE"]) assert.deepEqual(landingHeights(CombatSpells[name], npcTarget(id)), [124, 124], name);
    assert.equal(landingHeights(CombatSpells.ICE_BARRAGE, npcTarget(id))[1], 124, "ICE_BARRAGE splash");
    assert.equal(landingHeights(CombatSpells.INFERIOR_DEMONBANE, npcTarget(id))[1], 124, "Arceuus splash");
    const staff = Object.create(CombatSpells.WIND_STRIKE, { spellId: { value: () => 27275 } }); // Tumeken's shadow
    assert.deepEqual(landingHeights(staff, npcTarget(id)), [124, 124], "powered staff");
    const white = Graphic.atHeight(spotanim("slayer_magicdart_enchanted_impact"), 124);
    assert.equal(MagicCombatMethod.landingGraphic(npcTarget(id), CombatSpells.MAGIC_DART, true, white), white);
  }
  assert.deepEqual(landingHeights(CombatSpells.MAGIC_DART, npcTarget(5874)), [248, 248]);
});
